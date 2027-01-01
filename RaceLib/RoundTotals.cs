using System;
using System.Collections.Generic;
using System.Linq;

namespace RaceLib
{
    public enum TotalBy
    {
        Points,
        BestLaps,
        EventLaps,
        RaceTime,
        LapCount,
        PackCount
    }

    public class RoundTotal
    {
        public int Position { get; set; }
        public Pilot Pilot { get; set; }
        public Brackets Bracket { get; set; }
        public int Total { get; set; }
        public TimeSpan? Time { get; set; }
        public Dictionary<Round, int> PerRound { get; } = new Dictionary<Round, int>();
    }

    // Each pilot's total over a round and the ones before it, or over its whole stage. As the
    // results stages on the rounds screen (UI/Nodes/Rounds/Event*Node.cs) work it out.
    public static class RoundTotals
    {
        public static TotalBy ChosenFor(Stage stage)
        {
            if (stage?.TimeSummary != null)
            {
                switch (stage.TimeSummary.TimeSummaryType)
                {
                    case TimeSummary.TimeSummaryTypes.EventLap: return TotalBy.EventLaps;
                    case TimeSummary.TimeSummaryTypes.RaceTime: return TotalBy.RaceTime;
                    default: return TotalBy.BestLaps;
                }
            }
            if (stage != null && stage.LapCountAfterRound)
                return TotalBy.LapCount;
            if (stage != null && stage.PackCountAfterRound)
                return TotalBy.PackCount;
            return TotalBy.Points;
        }

        public static List<RoundTotal> Calculate(EventManager events, Round round, TotalBy by)
        {
            Race[] races = RacesCounted(events, round, by);
            Round[] rounds = races.Select(r => r.Round).Distinct().ToArray();
            bool rollOver = round.Stage?.PointSummary != null && round.Stage.PointSummary.RoundPositionRollover;
            bool dropWorst = round.Stage?.PointSummary != null && round.Stage.PointSummary.DropWorstRound;

            List<RoundTotal> totals = new List<RoundTotal>();
            foreach (Pilot pilot in races.SelectMany(r => r.Pilots).Where(p => p != null && !p.PracticePilot).Distinct())
            {
                Race[] flown = races.Where(r => r.HasPilot(pilot)).ToArray();
                RoundTotal total = new RoundTotal { Pilot = pilot };
                Brackets[] brackets = flown.Select(r => r.Bracket).Distinct().ToArray();
                bool isTime = by == TotalBy.BestLaps || by == TotalBy.EventLaps || by == TotalBy.RaceTime;
                total.Bracket = isTime && brackets.Length > 1 ? Brackets.None : brackets[0];

                if (by == TotalBy.Points)
                {
                    Result[] results = events.ResultManager.GetCreateResults(flown, pilot, rollOver).ToArray();
                    foreach (Result result in results.Where(r => r.ResultType == Result.ResultTypes.Race))
                        total.PerRound[result.Round] = total.PerRound.GetValueOrDefault(result.Round) + result.Points;
                    total.Total = events.ResultManager.GetPointsTotal(results, dropWorst);
                }
                else if (isTime)
                {
                    int laps = LapsTimed(events, by);
                    TimeSpan time = (by == TotalBy.RaceTime ? LapRecordManager.GetBestRaceTime(flown, pilot, laps) : LapRecordManager.GetBestLaps(flown, pilot, laps)).TotalTime();
                    if (time != TimeSpan.MaxValue && time != TimeSpan.Zero)
                        total.Time = time;
                }
                else
                {
                    foreach (Race race in flown.Where(r => r.Started))
                        total.PerRound[race.Round] = total.PerRound.GetValueOrDefault(race.Round) + (by == TotalBy.LapCount ? race.GetValidLapsCount(pilot, false) : 1);
                    total.Total = total.PerRound.Values.Sum();
                }
                totals.Add(total);
            }

            totals = totals.OrderBy(t => t.Bracket)
                .ThenByDescending(t => t.Total)
                .ThenBy(t => t.Time ?? TimeSpan.MaxValue)
                .ThenBy(t => events.LapRecordManager.GetPBTimePosition(t.Pilot))
                .ToList();
            foreach (IGrouping<Brackets, RoundTotal> bracket in totals.GroupBy(t => t.Bracket))
                foreach (RoundTotal total in bracket)
                    total.Position = 1 + bracket.Count(o => o.Total > total.Total || (o.Time ?? TimeSpan.MaxValue) < (total.Time ?? TimeSpan.MaxValue));
            return totals;
        }

        public static int LapsTimed(EventManager events, TotalBy by)
        {
            return by == TotalBy.BestLaps ? events.Event.PBLaps : events.Event.Laps;
        }

        public static Race[] RacesCounted(EventManager events, Round round, TotalBy by)
        {
            IEnumerable<Race> races = by == TotalBy.Points ? events.ResultManager.GetRoundPointRaces(round) : events.ResultManager.GetRoundRaces(round);
            return races.ToArray();
        }
    }
}
