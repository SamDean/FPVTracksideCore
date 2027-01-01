using RaceLib;
using RaceLib.Format;
using System;
using System.Collections.Generic;
using System.Linq;
using Tools;

namespace Webb.Api
{
    // /api/v1/rounds: making rounds from the one before, formats and totals, as on the rounds screen.
    public partial class RestApi
    {
        private const string SheetPrefix = "sheet:";
        private const string ScriptPrefix = "script:";

        private RoundManager RoundManager { get { return eventManager.RoundManager; } }

        private void RegisterRounds()
        {
            const string tag = "Rounds";

            Get("rounds/formats", tag, "List the formats a round can start", typeof(RoundFormatDto), r => RoundFormats(), array: true);
            Write("POST", "rounds/{roundId}/next", tag, "Make the round after this one", typeof(RoundNextRequest), typeof(RoundMadeDto), NextRound,
                "`Shuffle` mixes the pilots so they meet others. `Copy` repeats the races. `Ordered` fills race 1 with the first of `pilots`, then race 2. `Seeded` spreads them over the races in turn. `Final` puts the best in race A. `Continue` is for a round of a format that makes its own rounds. Refused (409) when no races come of it.", status: 201);
            Write("POST", "rounds/{roundId}/fill", tag, "Put the pilots who aren't in the round yet in races", null, typeof(RoundMadeDto), FillRound);
            Write("POST", "rounds/{roundId}/format", tag, "Start a format", typeof(RoundFormatRequest), typeof(RoundMadeDto), StartFormat,
                "In this round when it has no races, otherwise in the one after it. Returns the round it starts in.");
            Get("rounds/{roundId}/totals", tag, "Totals over several rounds", typeof(RoundTotalsDto), r => Totals(RoundRef(r), ParseTotalBy(r.Query["by"])),
                "Over the round's stage, or this round and those before it when it has none. `?by=` is Points, BestLaps, EventLaps, RaceTime, LapCount or PackCount; without it, what was chosen for the stage.", query: new[] { "by" });
            Write("PUT", "rounds/{roundId}/totals", tag, "Choose which totals the stage shows", typeof(RoundTotalsRequest), typeof(RoundTotalsDto), SetTotals,
                "Puts the round and those before it in a stage when it isn't in one.");
            Write("PUT", "races/{raceId}/pilots/{pilotId}/result", "Results", "Set a pilot's result by hand", typeof(PilotResultRequest), typeof(RaceDto), SetPilotResult,
                "Ends the race if it hasn't been flown. Refused (409) while the race is running. Changing a lap afterwards works the results out again.");

            Write("PUT", "races/{raceId}/results", "Results", "Set a race's whole result by hand", typeof(PlaceRequest), typeof(RaceDto), SetRaceResults,
                "The body is an array of the race's pilots in finishing order. Those left out didn't finish. Otherwise as for one pilot, but a bracket sees it all at once.", requestArray: true);

            Examples(new Dictionary<string, string>
            {
                ["POST rounds/{roundId}/next"] = "{ \"how\": \"Shuffle\", \"newChannels\": false }",
                ["POST rounds/{roundId}/format"] = "{ \"format\": \"DoubleElimination\" }",
                ["PUT rounds/{roundId}/totals"] = "{ \"by\": \"Points\" }",
                ["PUT races/{raceId}/results"] = "[ { \"pilot\": \"{{pilot.name}}\" } ]",
                ["PUT races/{raceId}/pilots/{pilotId}/result"] = "{ \"position\": 1 }",
            });
        }

        private List<RoundFormatDto> RoundFormats()
        {
            List<RoundFormatDto> formats = Enum.GetValues<StageTypes>().Where(t => t != StageTypes.Default)
                .Select(t => new RoundFormatDto { Key = t.ToString(), Name = t.ToString().CamelCaseToHuman() }).ToList();
            formats.AddRange(RoundManager.LuaFormatManager.GetScriptFiles()
                .Select(s => new RoundFormatDto { Key = ScriptPrefix + s.FileInfo.Name, Name = s.Name, Description = s.Description }));
            formats.AddRange(RoundManager.SheetFormatManager.Sheets
                .Select(s => new RoundFormatDto { Key = SheetPrefix + s.FileInfo.Name, Name = s.Name, Pilots = s.Pilots }));
            return formats;
        }

        private object NextRound(ApiRequest r)
        {
            Round round = RoundRef(r);
            RoundNextRequest body = r.BodyAs<RoundNextRequest>();
            NextRoundKind how;
            if (!Enum.TryParse(body.How, true, out how) || !Enum.IsDefined(how) || char.IsDigit(body.How[0]))
                throw ApiException.BadRequest("'how' must be one of " + string.Join(", ", Enum.GetNames<NextRoundKind>()));
            if (body.Races.HasValue && (body.Races < 1 || body.Races > 100))
                throw ApiException.BadRequest("'races' must be from 1 to 100");
            EventTypes type = ParseEventType(body.EventType, round.EventType);
            if (type != round.EventType && (how == NextRoundKind.Final || how == NextRoundKind.Continue))
                throw ApiException.BadRequest("'eventType' can't be changed for " + how);

            RoundPlan plan = how == NextRoundKind.Copy || how == NextRoundKind.Final || how == NextRoundKind.Continue ? null : PlanRound(round, how, body, type);
            return MakeRounds(round, plan?.Pilots, () =>
            {
                switch (how)
                {
                    case NextRoundKind.Copy:
                        RoundManager.CloneRound(round, type == round.EventType ? round.Stage : null, type);
                        break;
                    case NextRoundKind.Final:
                        RoundManager.GenerateFinal(round);
                        break;
                    case NextRoundKind.Continue:
                        RoundManager.ContinueStage(round);
                        break;
                    default:
                        RoundManager.GenerateRound(plan);
                        break;
                }
            });
        }

        private RoundPlan PlanRound(Round round, NextRoundKind how, RoundNextRequest body, EventTypes type)
        {
            RoundPlan plan = new RoundPlan(eventManager, round, round.Stage);
            plan.EventType = type;
            plan.ChannelChange = body.NewChannels ? RoundPlan.ChannelChangeEnum.Change : RoundPlan.ChannelChangeEnum.KeepFromPreviousRound;
            if (body.Channels != null && body.Channels.Any())
                plan.Channels = EventChannels(body.Channels);
            if (body.Pilots != null)
                plan.Pilots = DistinctPilots(body.Pilots);
            if (!plan.Pilots.Any())
                plan.Pilots = eventManager.Event.Pilots.Where(p => p != null && !p.PracticePilot).ToArray();

            int seats = plan.Channels.GetChannelGroups().Count();
            plan.NumberOfRaces = body.Races ?? (int)Math.Ceiling(plan.Pilots.Length / (double)Math.Max(1, seats));
            plan.AutoNumberOfRaces = false;
            if (plan.Pilots.Length > plan.NumberOfRaces * seats)
                throw ApiException.BadRequest(plan.Pilots.Length + " pilots don't fit in " + plan.NumberOfRaces + " races of " + seats);

            plan.PilotSeeding = how == NextRoundKind.Ordered ? PilotOrdering.Ordered : how == NextRoundKind.Seeded ? PilotOrdering.Seeded : PilotOrdering.MinimisePreviouslyFlown;
            return plan;
        }

        private object FillRound(ApiRequest r)
        {
            Round round = RoundRef(r);
            int before = RaceManager.Races.Sum(x => x.PilotCount);
            RoundManager.GenerateFillRound(round, new AutoFormat(eventManager), new RoundPlan(eventManager, null, null));
            if (RaceManager.Races.Sum(x => x.PilotCount) == before)
                throw ApiException.Conflict("every pilot is already in the round");
            Log("round filled " + round);
            return Made(round, eventManager.Event.Pilots.Where(p => p != null && !p.PracticePilot));
        }

        private RoundMadeDto Made(Round round, IEnumerable<Pilot> wanted)
        {
            return Fill(new RoundMadeDto
            {
                LeftOut = (wanted ?? Enumerable.Empty<Pilot>()).Except(RaceManager.GetRaces(round).SelectMany(x => x.Pilots)).Select(p => p.Name).ToList(),
            }, round);
        }

        private object StartFormat(ApiRequest r)
        {
            Round round = RoundRef(r);
            RoundFormatRequest body = r.BodyAs<RoundFormatRequest>();
            RoundFormatDto format = RoundFormats().FirstOrDefault(f => string.Equals(f.Key, body.Format, StringComparison.OrdinalIgnoreCase));
            if (format == null)
                throw ApiException.BadRequest("unknown format '" + body.Format + "'; see GET rounds/formats");
            if (round.Stage != null && round.Stage.GeneratesRounds)
                throw ApiException.Conflict("the round is already in the stage " + round.Stage.Name);

            Pilot[] pilots = body.Pilots != null ? DistinctPilots(body.Pilots) : eventManager.Event.Pilots.Where(p => p != null && !p.PracticePilot).ToArray();
            if (pilots.Length < 2)
                throw ApiException.BadRequest("a format needs at least 2 pilots");
            if (format.Pilots.HasValue && pilots.Length > format.Pilots)
                throw ApiException.BadRequest(format.Name + " is for " + format.Pilots + " pilots, not " + pilots.Length);

            return MakeRounds(round, pilots, () =>
            {
                if (format.Key.StartsWith(SheetPrefix))
                    RoundManager.GenerateStageRound(round, StageTypes.Default, pilots, stage =>
                    {
                        stage.Name = format.Name;
                        stage.SheetFormatFilename = format.Key.Substring(SheetPrefix.Length);
                        RoundManager.SheetFormatManager.LoadSheet(stage, pilots, true, round);
                    });
                else if (format.Key.StartsWith(ScriptPrefix))
                    RoundManager.GenerateStageRound(round, StageTypes.Default, pilots, stage =>
                    {
                        stage.Name = format.Name;
                        stage.ScriptFormatFilename = format.Key.Substring(ScriptPrefix.Length);
                    });
                else
                    RoundManager.GenerateStageRound(round, Enum.Parse<StageTypes>(format.Key), pilots);
            });
        }

        // The generators log their errors and leave an empty round or stage behind. This takes those
        // away again and says so.
        private RoundMadeDto MakeRounds(Round from, IEnumerable<Pilot> wanted, Action make)
        {
            HashSet<Round> rounds = Rounds().ToHashSet();
            HashSet<Race> races = RaceManager.Races.ToHashSet();
            Stage stage = from.Stage;

            make();

            Race first = RaceManager.Races.Where(x => x.Valid && !races.Contains(x) && x.PilotCount > 0).OrderBy(x => x.Round.Order).ThenBy(x => x.RaceNumber).FirstOrDefault();
            if (first == null)
            {
                Stage made = Rounds().Where(x => !rounds.Contains(x)).Select(x => x.Stage).Append(from.Stage).FirstOrDefault(s => s != null && s != stage);
                foreach (Round empty in Rounds().Where(x => !rounds.Contains(x)).ToArray())
                    RoundManager.RemoveRound(empty);
                RoundManager.DeleteStage(made);
                throw ApiException.Conflict("that made no races. Either the format is finished, the round after this one is already made, or there are no pilots for it");
            }
            Log("round made " + first.Round);
            return Made(first.Round, wanted);
        }

        private Pilot[] DistinctPilots(IEnumerable<string> references)
        {
            List<Pilot> pilots = references.Select(x => PilotRef(x)).ToList();
            Pilot twice = pilots.GroupBy(p => p).FirstOrDefault(g => g.Count() > 1)?.Key;
            if (twice != null)
                throw ApiException.BadRequest(twice.Name + " is listed twice");
            return pilots.ToArray();
        }

        private Channel[] EventChannels(IEnumerable<string> references)
        {
            Channel[] channels = references.Select(ChannelRef).Distinct().ToArray();
            Channel other = channels.FirstOrDefault(c => !eventManager.Channels.Contains(c));
            if (other != null)
                throw ApiException.BadRequest(other.ToStringShort() + " isn't one of the event's channels");
            return channels;
        }

        private TotalBy? ParseTotalBy(string by)
        {
            if (string.IsNullOrWhiteSpace(by))
                return null;
            TotalBy parsed;
            if (!Enum.TryParse(by, true, out parsed) || !Enum.IsDefined(parsed))
                throw ApiException.BadRequest("'by' must be one of " + string.Join(", ", Enum.GetNames<TotalBy>()));
            return parsed;
        }

        private RoundTotalsDto Totals(Round round, TotalBy? chosen)
        {
            TotalBy by = chosen ?? RoundTotals.ChosenFor(round.Stage);
            Round[] rounds = RoundTotals.RacesCounted(eventManager, round, by).Select(x => x.Round).Distinct().OrderBy(x => x.Order).ToArray();
            return new RoundTotalsDto
            {
                By = by.ToString(),
                Stage = round.Stage?.Name,
                Laps = by == TotalBy.BestLaps || by == TotalBy.EventLaps ? RoundTotals.LapsTimed(eventManager, by) : (int?)null,
                Rounds = rounds.Select(ToDto).ToList(),
                Pilots = RoundTotals.Calculate(eventManager, round, by).Select(t => new PilotTotalDto
                {
                    Position = t.Position,
                    PilotId = t.Pilot.ID,
                    Name = t.Pilot.Name,
                    Bracket = t.Bracket == Brackets.None ? null : t.Bracket.ToString(),
                    Total = t.Total,
                    TimeSeconds = t.Time.HasValue ? Math.Round(t.Time.Value.TotalSeconds, 3) : (double?)null,
                    PerRound = rounds.Select(x => t.PerRound.TryGetValue(x, out int n) ? n : (int?)null).ToList(),
                }).ToList(),
            };
        }

        private object SetTotals(ApiRequest r)
        {
            Round round = RoundRef(r);
            TotalBy? by = ParseTotalBy(r.BodyAs<RoundTotalsRequest>().By);
            switch (by)
            {
                case null: throw ApiException.BadRequest("'by' is required");
                case TotalBy.Points: RoundManager.AddSumPoints(round); break;
                case TotalBy.BestLaps: RoundManager.AddTimeSummary(round, TimeSummary.TimeSummaryTypes.PB); break;
                case TotalBy.EventLaps: RoundManager.AddTimeSummary(round, TimeSummary.TimeSummaryTypes.EventLap); break;
                case TotalBy.RaceTime: RoundManager.AddTimeSummary(round, TimeSummary.TimeSummaryTypes.RaceTime); break;
                case TotalBy.LapCount: RoundManager.AddLapCount(round); break;
                case TotalBy.PackCount: RoundManager.AddPackCount(round); break;
            }
            Log("totals of " + round + " by " + by);
            return Totals(round, by);
        }

        private Race RaceWithResults(ApiRequest r)
        {
            Race race = RaceRef(r);
            NotWhileRunning(race);
            if (!race.Type.HasPoints())
                throw ApiException.Conflict("only races with points have results to set");
            return race;
        }

        private object SetRaceResults(ApiRequest r)
        {
            Race race = RaceWithResults(r);
            List<PlaceRequest> places = r.BodyAsArray<List<PlaceRequest>>();
            Pilot[] order = DistinctPilots(places.Select(p => p.Pilot));
            Pilot other = order.FirstOrDefault(p => !race.HasPilot(p));
            if (other != null)
                throw ApiException.BadRequest(other.Name + " isn't in the race");

            eventManager.ResultManager.SetResults(race, order, order.Where((p, i) => places[i].Dnf));
            Log("result set by hand " + race.RaceName);
            return ToDto(race);
        }

        private object SetPilotResult(ApiRequest r)
        {
            Race race = RaceWithResults(r);
            Pilot pilot = PilotRef(r.Param("pilotId"));
            if (!race.HasPilot(pilot))
                throw ApiException.NotFound("pilot in the race");

            PilotResultRequest body = r.BodyAs<PilotResultRequest>();
            int last = eventManager.Event.Channels.GetChannelGroups().Count();
            if (!body.Dnf && (!body.Position.HasValue || body.Position < 1 || body.Position > last))
                throw ApiException.BadRequest("'position' must be from 1 to " + last + ", or 'dnf' true");

            ResultManager results = eventManager.ResultManager;
            if (body.Dnf)
                results.SetResult(race, pilot, last, results.PointsSettings.DNFPoints, true);
            else
                results.SetResult(race, pilot, body.Position.Value, results.GetPoints(body.Position.Value), false);
            Log("result set by hand " + race.RaceName + " " + pilot.Name + (body.Dnf ? " DNF" : " " + body.Position));
            return ToDto(race);
        }

        private enum NextRoundKind { Shuffle, Copy, Ordered, Seeded, Final, Continue }
    }

    [Doc("A format that makes races.")]
    public class RoundFormatDto
    {
        [Doc("What to send as `format`.", Example = "DoubleElimination")] public string Key { get; set; }
        [Doc("Name to show.")] public string Name { get; set; }
        [Doc("What it does, when its maker said so.")] public string Description { get; set; }
        [Doc("Most pilots it can take. Null for any number.")] public int? Pilots { get; set; }
    }

    [Doc("A round that was made.")]
    public class RoundMadeDto : RoundDto
    {
        [Doc("Names of pilots who were meant to fly in it but aren't in a race, such as when no channel was free for them.")] public List<string> LeftOut { get; set; }
    }

    [Doc("How to make the next round.")]
    public class RoundNextRequest
    {
        [Doc("How its races are made.", Required = true, Values = new[] { "Shuffle", "Copy", "Ordered", "Seeded", "Final", "Continue" })] public string How { get; set; }
        [Doc("Race type of the new round. The same as this one when left out. Not for Final and Continue.", Example = "Race")] public string EventType { get; set; }
        [Doc("Shuffle: also move pilots to other channels. Otherwise they keep theirs where they can.")] public bool NewChannels { get; set; }
        [Doc("Shuffle, Ordered and Seeded: the pilots (IDs or names), best first. All of the round's pilots when left out.")] public List<string> Pilots { get; set; }
        [Doc("Shuffle, Ordered and Seeded: number of races. As few as fit when left out.")] public int? Races { get; set; }
        [Doc("Shuffle, Ordered and Seeded: only use these of the event's channels.")] public List<string> Channels { get; set; }
    }

    [Doc("Which format to start, and with whom.")]
    public class RoundFormatRequest
    {
        [Doc("A `key` from GET rounds/formats.", Required = true, Example = "DoubleElimination")] public string Format { get; set; }
        [Doc("The pilots (IDs or names), top seed first. All of the event's pilots when left out.")] public List<string> Pilots { get; set; }
    }

    [Doc("Which totals to show.")]
    public class RoundTotalsRequest
    {
        [Doc("What to add up.", Required = true, Values = new[] { "Points", "BestLaps", "EventLaps", "RaceTime", "LapCount", "PackCount" })] public string By { get; set; }
    }

    [Doc("Totals over several rounds.")]
    public class RoundTotalsDto
    {
        [Doc("What is added up.", Example = "Points")] public string By { get; set; }
        [Doc("Stage name, if the rounds are in one.")] public string Stage { get; set; }
        [Doc("BestLaps and EventLaps: how many laps in a row are timed.")] public int? Laps { get; set; }
        [Doc("The rounds counted, in running order.")] public List<RoundDto> Rounds { get; set; }
        [Doc("Best first. Per bracket when there are brackets.")] public List<PilotTotalDto> Pilots { get; set; }
    }

    [Doc("A pilot's total.")]
    public class PilotTotalDto
    {
        [Doc("Position, per bracket. Equal totals share one.")] public int Position { get; set; }
        [Doc("Pilot ID.")] public Guid PilotId { get; set; }
        [Doc("Pilot name.")] public string Name { get; set; }
        [Doc("Bracket, if any.")] public string Bracket { get; set; }
        [Doc("Points, laps or packs. 0 when it is about time.")] public int Total { get; set; }
        [Doc("Seconds, when it is about time. Null without one.")] public double? TimeSeconds { get; set; }
        [Doc("Points, laps or packs in each of `rounds`. Null where the pilot has none.")] public List<int?> PerRound { get; set; }
    }

    [Doc("A pilot's place in a result set by hand.")]
    public class PlaceRequest
    {
        [Doc("Pilot ID or name.", Required = true)] public string Pilot { get; set; }
        [Doc("Did not finish.")] public bool Dnf { get; set; }
    }

    [Doc("A result set by hand.")]
    public class PilotResultRequest
    {
        [Doc("Position, from 1.")] public int? Position { get; set; }
        [Doc("Did not finish.")] public bool Dnf { get; set; }
    }
}
