using RaceLib;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Webb.Api
{
    // /api/v1/training: packs flown, handicap scales and the day's leaderboard (RaceLib/Training.cs).
    public partial class RestApi
    {
        private const double MinScale = 0.5;
        private const double MaxScale = 3;
        private const int MinPackTime = 10;
        private const int MaxPackTime = 3600;

        private void RegisterTraining()
        {
            const string tag = "Training";

            Get("training", tag, "The day's training leaderboard", typeof(TrainingDto), Training,
                "Ranked by `?rankBy=`: BestLap (when left out), BestLaps (the fastest `?laps=` in a row, 3 when left out), MostLaps or MostPacks. Times are divided by the pilot's handicap scale, counts aren't. `?date=2026-10-11` picks a day; without it, the latest day with training laps.",
                query: new[] { "date", "rankBy", "laps" });
            Write("POST", "training/open", tag, "Go to training", null, typeof(OkDto), r =>
            {
                TrainingSession.Prepare(eventManager?.Event, (eventOpener ?? App).AddEvent);
                IEventOpener window = eventOpener ?? App;
                LeaveEvent(() => window.OpenEvent(TrainingSession.EventId));
                return new OkDto { Ok = true };
            }, "Opens training in place of the event, bringing its pilots along. Timing starts by itself and goes on until paused. As with POST /app/events/{eventId}/open, poll GET /api/v1 until `eventId` changes. Go back by opening an event.", role: ApiRole.Admin);
            Write("POST", "training/pause", tag, "Stop timing", null, typeof(TrainingDto), r =>
            {
                InTraining(r).Pause();
                return Training(r);
            });
            Write("POST", "training/resume", tag, "Time again", null, typeof(TrainingDto), r =>
            {
                InTraining(r).Resume();
                return Training(r);
            });
            Write("PUT", "training/channels/{channel}", tag, "Say who is flying on a channel", typeof(TrainingSeatRequest), typeof(TrainingDto), r =>
            {
                bool self = MayOnlySeatThemselves(r);
                TrainingSession session = self ? OpenTraining() : InTraining(r);
                Channel channel = ChannelRef(r.Param("channel"));
                string who = r.BodyAs<TrainingSeatRequest>().Pilot;
                Pilot pilot = string.IsNullOrEmpty(who) ? null : PilotRef(who);
                Pilot there = session.Seat(channel, pilot, self);
                if (there != null)
                    throw ApiException.Conflict(there.Name + " is on that channel; they have to leave it first");
                if (self)
                    Log("training channel " + channel.ToStringShort() + ": " + (pilot?.Name ?? "free") + ", without signing in, from " + ApiAuth.RemoteAddress(r.Context));
                return Training(r);
            }, "Any time, also while others fly. Takes the pilot off the channel they were on, and whoever was on this one. Laps stay with whoever flew them. Needs the Operator role, unless `selfRegister` is on: then anyone at the venue may take a free channel or leave one.", role: ApiRole.None);
            Write("PATCH", "training", tag, "Let pilots register themselves, or not", typeof(TrainingOptionsRequest), typeof(TrainingDto), r =>
            {
                RequireRaceControl(r);
                TrainingOptionsRequest body = r.BodyAs<TrainingOptionsRequest>();
                if (!body.SelfRegister.HasValue)
                    throw ApiException.BadRequest("'selfRegister' is required");
                new TrainingOptions { SelfRegister = body.SelfRegister.Value }.Write();
                Log("training self-registration " + (body.SelfRegister.Value ? "on" : "off"));
                return Training(r);
            });
            Write("PATCH", "training/pilots/{pilotId}", tag, "Set a pilot's handicap scale or pack time", typeof(TrainingPilotRequest), typeof(TrainingPilotDto), PatchTrainingPilot,
                "Open to anyone at the venue, so pilots can set their own. Kept between events.", role: ApiRole.None);
        }

        // For changing it, which is race control like any other.
        private TrainingSession InTraining(ApiRequest r)
        {
            RequireRaceControl(r);
            return OpenTraining();
        }

        // True for someone who isn't signed in, or can't run races, while the organiser lets pilots
        // register themselves. Throws for them when that is off.
        private bool MayOnlySeatThemselves(ApiRequest r)
        {
            if (r.Caller.Role >= ApiRole.Operator && MayControlRaces(r))
                return false;
            if (SelfRegisterOpen(r))
                return true;
            ApiAuth.Require(r.Context, ApiRole.Operator);
            RequireRaceControl(r);
            return false;
        }

        private bool SelfRegisterOpen(ApiRequest r)
        {
            return eventManager.Training.Active && TrainingOptions.Read().SelfRegister && ApiAuth.IsFromOwnPage(r.Context.Request);
        }

        private TrainingSession OpenTraining()
        {
            return eventManager.Training.Active ? eventManager.Training : throw ApiException.Conflict("training isn't open; open it with POST /training/open");
        }

        private static TrainingRanking Ranking(string rankBy, int? laps)
        {
            TrainingRanking ranking = new TrainingRanking();
            if (!string.IsNullOrEmpty(rankBy))
            {
                TrainingRankBy by;
                if (int.TryParse(rankBy, out _) || !Enum.TryParse(rankBy, true, out by))
                    throw ApiException.BadRequest("'rankBy' must be one of: " + string.Join(", ", Enum.GetNames<TrainingRankBy>()));
                ranking.RankBy = by;
            }
            if (laps.HasValue && (laps < 2 || laps > 50))
                throw ApiException.BadRequest("'laps' must be from 2 to 50");
            ranking.Laps = laps ?? ranking.Laps;
            return ranking;
        }

        private object Training(ApiRequest r)
        {
            int asked = 0;
            string laps = r.Query["laps"];
            if (!string.IsNullOrEmpty(laps) && !int.TryParse(laps, NumberStyles.None, CultureInfo.InvariantCulture, out asked))
                throw ApiException.BadRequest("'laps' must be a number");
            TrainingRanking ranking = Ranking(r.Query["rankBy"], string.IsNullOrEmpty(laps) ? (int?)null : asked);
            TrainingSession session = eventManager.Training;
            Race flying = session.Active ? RaceManager.CurrentRace : null;
            DateTime? day = null;
            string date = r.Query["date"];
            if (!string.IsNullOrEmpty(date))
            {
                DateTime parsed;
                if (!DateTime.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out parsed))
                    throw ApiException.BadRequest("'date' must look like 2026-10-11");
                day = parsed;
            }

            DateTime? used;
            List<TrainingCrossing> crossings = TrainingLeaderboard.CrossingsOn(RaceManager.Races, day, out used);
            Dictionary<Guid, string> names = eventManager.Event.Pilots.ToDictionary(p => p.ID, p => p.Name);
            return new TrainingDto
            {
                Active = session.Active,
                State = !session.Active ? "closed" : session.Paused ? "paused" : session.Timing ? "timing" : "waiting",
                Problem = session.Problem,
                SelfRegister = TrainingOptions.Read().SelfRegister,
                RankBy = ranking.RankBy.ToString(),
                RankLaps = ranking.Laps,
                Channels = (flying?.PilotChannelsSafe ?? new PilotChannel[0]).Where(pc => pc.Pilot != null).Select(pc => new TrainingSeatDto { ChannelId = pc.Channel.ID, PilotId = pc.Pilot.ID }).ToList(),
                Date = used?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                // A pilot taken off the event's list isn't shown, even if they flew.
                Pilots = TrainingLeaderboard.Calculate(names.Keys, crossings.Where(c => names.ContainsKey(c.PilotId)), TrainingSettings.Read(), ranking).Select(s => new TrainingStandingDto
                {
                    PilotId = s.PilotId,
                    Name = names[s.PilotId],
                    Scale = s.Settings.Scale,
                    PackTimeSeconds = s.Settings.PackTimeSeconds,
                    Laps = s.Laps,
                    Packs = s.Packs,
                    Position = s.Position,
                    BestSeconds = Seconds(s.Best),
                    AdjustedSeconds = Seconds(s.Adjusted),
                    GapUpSeconds = Seconds(s.GapUp),
                    GapDownSeconds = Seconds(s.GapDown),
                    RunSeconds = Seconds(s.BestRun),
                    AdjustedRunSeconds = Seconds(s.AdjustedRun),
                    GapUpCount = s.CountUp,
                    GapDownCount = s.CountDown,
                }).ToList(),
            };
        }

        private static double? Seconds(TimeSpan? time)
        {
            return time.HasValue ? Math.Round(time.Value.TotalSeconds, 3) : (double?)null;
        }

        private object PatchTrainingPilot(ApiRequest r)
        {
            // No sign-in protects this, so at least keep other websites out.
            if (!ApiAuth.IsFromOwnPage(r.Context.Request))
                throw new ApiException(403, "forbidden", "training settings can only be changed from FPVTrackside's own pages");

            Pilot pilot = PilotRef(r.Param("pilotId"));
            TrainingPilotRequest body = r.BodyAs<TrainingPilotRequest>();
            if (!body.Scale.HasValue && !body.PackTimeSeconds.HasValue)
                throw ApiException.BadRequest("send 'scale', 'packTimeSeconds' or both");
            if (body.Scale.HasValue && !(body.Scale >= MinScale && body.Scale <= MaxScale))
                throw ApiException.BadRequest("'scale' must be from " + MinScale.ToString(CultureInfo.InvariantCulture) + " to " + MaxScale.ToString(CultureInfo.InvariantCulture));
            if (body.PackTimeSeconds.HasValue && (body.PackTimeSeconds < MinPackTime || body.PackTimeSeconds > MaxPackTime))
                throw ApiException.BadRequest("'packTimeSeconds' must be from " + MinPackTime + " to " + MaxPackTime);

            TrainingPilotSettings settings = TrainingSettings.Change(pilot.ID, body.Scale, body.PackTimeSeconds);
            Log("training settings for " + pilot.Name + ": scale " + settings.Scale.ToString(CultureInfo.InvariantCulture) + ", pack time " + settings.PackTimeSeconds + "s, from " + ApiAuth.RemoteAddress(r.Context));
            return new TrainingPilotDto { PilotId = pilot.ID, Scale = settings.Scale, PackTimeSeconds = settings.PackTimeSeconds };
        }
    }

    [Doc("One day's training leaderboard.")]
    public class TrainingDto
    {
        [Doc("Training is open, rather than a race event.")] public bool Active { get; set; }
        [Doc("What it is doing.", Values = new[] { "closed", "waiting", "timing", "paused" })] public string State { get; set; }
        [Doc("Why it is still waiting. Null otherwise.")] public string Problem { get; set; }
        [Doc("Without signing in, people may add themselves, enter their own details and picture, and take a free channel or leave one.")] public bool SelfRegister { get; set; }
        [Doc("What this is ranked by.", Values = new[] { "BestLap", "BestLaps", "MostLaps", "MostPacks" })] public string RankBy { get; set; }
        [Doc("How many laps in a row BestLaps counts.")] public int RankLaps { get; set; }
        [Doc("Who is flying on which channel now.")] public List<TrainingSeatDto> Channels { get; set; }
        [Doc("The day shown. Null when nobody has trained.", Example = "2026-10-11")] public string Date { get; set; }
        [Doc("Every pilot in the event, best first. Pilots without a lap come last.")] public List<TrainingStandingDto> Pilots { get; set; }
    }

    [Doc("A pilot's training day.")]
    public class TrainingStandingDto
    {
        [Doc("Pilot ID.")] public Guid PilotId { get; set; }
        [Doc("Pilot name.")] public string Name { get; set; }
        [Doc("Handicap scale. Adjusted time = real time / scale.")] public double Scale { get; set; }
        [Doc("A gap between laps longer than this counts as another pack, in seconds.")] public int PackTimeSeconds { get; set; }
        [Doc("Laps flown.")] public int Laps { get; set; }
        [Doc("Packs flown.")] public int Packs { get; set; }
        [Doc("Position. Null with nothing to rank by.")] public int? Position { get; set; }
        [Doc("Best real lap, in seconds.")] public double? BestSeconds { get; set; }
        [Doc("Best lap divided by the scale, in seconds.")] public double? AdjustedSeconds { get; set; }
        [Doc("Fastest laps in a row, in seconds, when ranked by BestLaps. Null if they haven't flown enough in one pack.")] public double? RunSeconds { get; set; }
        [Doc("That divided by the scale.")] public double? AdjustedRunSeconds { get; set; }
        [Doc("Laps or packs behind the pilot above, when ranked by those.")] public int? GapUpCount { get; set; }
        [Doc("Laps or packs ahead of the pilot below, when ranked by those.")] public int? GapDownCount { get; set; }
        [Doc("Adjusted time behind the pilot above, in seconds.")] public double? GapUpSeconds { get; set; }
        [Doc("Adjusted time ahead of the pilot below, in seconds.")] public double? GapDownSeconds { get; set; }
    }

    [Doc("Who is on a channel.")]
    public class TrainingSeatDto
    {
        [Doc("Channel ID.")] public Guid ChannelId { get; set; }
        [Doc("Pilot ID.")] public Guid PilotId { get; set; }
    }

    [Doc("The organiser's choices for training.")]
    public class TrainingOptionsRequest
    {
        [Doc("Without signing in, let people add themselves, enter their own details and picture, and take a free channel or leave one.", Required = true)] public bool? SelfRegister { get; set; }
    }

    [Doc("Who flies on a channel from now on.")]
    public class TrainingSeatRequest
    {
        [Doc("Pilot ID or name. Null frees the channel.")] public string Pilot { get; set; }
    }

    [Doc("A pilot's training settings.")]
    public class TrainingPilotDto
    {
        [Doc("Pilot ID.")] public Guid PilotId { get; set; }
        [Doc("Handicap scale.")] public double Scale { get; set; }
        [Doc("Pack time in seconds.")] public int PackTimeSeconds { get; set; }
    }

    [Doc("Changes to a pilot's training settings. Leave out anything you aren't changing.")]
    public class TrainingPilotRequest
    {
        [Doc("Handicap scale, 0.5 to 3.", Example = "1.3")] public double? Scale { get; set; }
        [Doc("Pack time in seconds, 10 to 3600.", Example = "120")] public int? PackTimeSeconds { get; set; }
    }
}
