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
                "Ranked by best lap divided by the pilot's handicap scale. `?date=2026-10-11` picks a day; without it, the latest day with training laps. Only rounds of type Training count.",
                query: new[] { "date" });
            Write("PATCH", "training/pilots/{pilotId}", tag, "Set a pilot's handicap scale or pack time", typeof(TrainingPilotRequest), typeof(TrainingPilotDto), PatchTrainingPilot,
                "Open to anyone at the venue, so pilots can set their own. Kept between events.", role: ApiRole.None);
        }

        private object Training(ApiRequest r)
        {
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
                Date = used?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                // A pilot taken off the event's list isn't shown, even if they flew.
                Pilots = TrainingLeaderboard.Calculate(names.Keys, crossings.Where(c => names.ContainsKey(c.PilotId)), TrainingSettings.Read()).Select(s => new TrainingStandingDto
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
        [Doc("Position by adjusted time. Null without a lap.")] public int? Position { get; set; }
        [Doc("Best real lap, in seconds.")] public double? BestSeconds { get; set; }
        [Doc("Best lap divided by the scale, in seconds.")] public double? AdjustedSeconds { get; set; }
        [Doc("Adjusted time behind the pilot above, in seconds.")] public double? GapUpSeconds { get; set; }
        [Doc("Adjusted time ahead of the pilot below, in seconds.")] public double? GapDownSeconds { get; set; }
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
