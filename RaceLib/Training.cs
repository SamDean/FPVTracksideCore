using Newtonsoft.Json;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Tools;

namespace RaceLib
{
    // What a pilot sets for training. Kept between events.
    public class TrainingPilotSettings
    {
        public const double DefaultScale = 1;
        public const int DefaultPackTimeSeconds = 120;

        // Lap times are divided by this to compare pilots: 1.3 turns 26.00 into 20.00.
        public double Scale { get; set; } = DefaultScale;

        // A longer gap than this between laps means the pilot went back for another pack.
        public int PackTimeSeconds { get; set; } = DefaultPackTimeSeconds;
    }

    // Training.json in FPVTrackside's working directory, by pilot ID.
    public static class TrainingSettings
    {
        public const string FileName = "Training.json";

        private static readonly object sync = new object();

        private static string FilePath { get { return IOTools.ResolveFromWorkingDirectory(FileName); } }

        public static Dictionary<Guid, TrainingPilotSettings> Read()
        {
            lock (sync)
            {
                if (!File.Exists(FilePath))
                    return new Dictionary<Guid, TrainingPilotSettings>();
                return JsonConvert.DeserializeObject<Dictionary<Guid, TrainingPilotSettings>>(File.ReadAllText(FilePath))
                    ?? new Dictionary<Guid, TrainingPilotSettings>();
            }
        }

        public static TrainingPilotSettings Change(Guid pilotId, double? scale, int? packTimeSeconds)
        {
            lock (sync)
            {
                Dictionary<Guid, TrainingPilotSettings> all = Read();
                TrainingPilotSettings settings;
                if (!all.TryGetValue(pilotId, out settings))
                    all[pilotId] = settings = new TrainingPilotSettings();
                settings.Scale = scale ?? settings.Scale;
                settings.PackTimeSeconds = packTimeSeconds ?? settings.PackTimeSeconds;

                // Written aside and moved, so a crash can't leave half a file.
                string temporary = FilePath + ".tmp";
                File.WriteAllText(temporary, JsonConvert.SerializeObject(all, Formatting.Indented));
                File.Move(temporary, FilePath, true);
                return settings;
            }
        }
    }

    // TrainingOptions.json in the working directory.
    public class TrainingOptions
    {
        public const string FileName = "TrainingOptions.json";

        // Pilots put themselves on a free channel without signing in.
        public bool SelfRegister { get; set; }

        public static TrainingOptions Read()
        {
            string path = IOTools.ResolveFromWorkingDirectory(FileName);
            return (File.Exists(path) ? JsonConvert.DeserializeObject<TrainingOptions>(File.ReadAllText(path)) : null) ?? new TrainingOptions();
        }

        public void Write()
        {
            File.WriteAllText(IOTools.ResolveFromWorkingDirectory(FileName), JsonConvert.SerializeObject(this));
        }
    }

    public enum TrainingRankBy
    {
        BestLap,
        // The fastest run of laps in a row.
        BestLaps,
        MostLaps,
        MostPacks
    }

    // Each viewer's own choice, so it isn't saved.
    public class TrainingRanking
    {
        public TrainingRankBy RankBy { get; set; } = TrainingRankBy.BestLap;

        // For BestLaps.
        public int Laps { get; set; } = 3;
    }

    public class TrainingCrossing
    {
        public Guid PilotId { get; set; }
        public DateTime Time { get; set; }

        // Null for the crossing that starts the first lap.
        public TimeSpan? Lap { get; set; }
    }

    public class TrainingStanding
    {
        public Guid PilotId { get; set; }
        public TrainingPilotSettings Settings { get; set; }
        public int Laps { get; set; }
        public int Packs { get; set; }
        public TimeSpan? Best { get; set; }
        public TimeSpan? Adjusted { get; set; }

        // The fastest run of laps in a row, when ranked by it. Never across a change of pack.
        public TimeSpan? BestRun { get; set; }
        public TimeSpan? AdjustedRun { get; set; }

        // Null with nothing to rank by. Shared when level.
        public int? Position { get; set; }

        // Between adjusted times. Null at the top, the bottom, without a position and when ranked by a count.
        public TimeSpan? GapUp { get; set; }
        public TimeSpan? GapDown { get; set; }

        // The same for laps or packs, when ranked by those.
        public int? CountUp { get; set; }
        public int? CountDown { get; set; }
    }

    public static class TrainingLeaderboard
    {
        public static List<TrainingStanding> Calculate(IEnumerable<Guid> pilots, IEnumerable<TrainingCrossing> crossings, IReadOnlyDictionary<Guid, TrainingPilotSettings> settings, TrainingRanking ranking = null)
        {
            ranking = ranking ?? new TrainingRanking();
            ILookup<Guid, TrainingCrossing> byPilot = crossings.ToLookup(c => c.PilotId);
            List<TrainingStanding> standings = pilots.Union(byPilot.Select(g => g.Key)).Select(id =>
            {
                TrainingPilotSettings mine;
                if (!settings.TryGetValue(id, out mine))
                    mine = new TrainingPilotSettings();
                TrainingCrossing[] flown = byPilot[id].OrderBy(c => c.Time).ToArray();
                List<List<TimeSpan>> packs = Packs(flown, TimeSpan.FromSeconds(mine.PackTimeSeconds));
                TimeSpan[] laps = packs.SelectMany(p => p).ToArray();
                TimeSpan? best = laps.Any() ? laps.Min() : (TimeSpan?)null;
                TimeSpan? run = ranking.RankBy == TrainingRankBy.BestLaps ? BestRun(packs, ranking.Laps) : null;
                return new TrainingStanding
                {
                    PilotId = id,
                    Settings = mine,
                    Laps = laps.Length,
                    Packs = packs.Count,
                    Best = best,
                    Adjusted = best / mine.Scale,
                    BestRun = run,
                    AdjustedRun = run / mine.Scale,
                };
            }).ToList();

            bool counts = ranking.RankBy == TrainingRankBy.MostLaps || ranking.RankBy == TrainingRankBy.MostPacks;
            Func<TrainingStanding, int> count = s => ranking.RankBy == TrainingRankBy.MostPacks ? s.Packs : s.Laps;
            Func<TrainingStanding, TimeSpan?> time = s => ranking.RankBy == TrainingRankBy.BestLaps ? s.AdjustedRun : s.Adjusted;
            // Lower is better. Null isn't ranked.
            Func<TrainingStanding, long?> score = s => counts ? (count(s) > 0 ? -count(s) : (long?)null) : time(s)?.Ticks;
            standings = standings.OrderBy(s => score(s) ?? long.MaxValue).ThenBy(s => s.Adjusted ?? TimeSpan.MaxValue).ToList();

            TrainingStanding[] ranked = standings.Where(s => score(s).HasValue).ToArray();
            for (int i = 0; i < ranked.Length; i++)
            {
                bool tied = i > 0 && score(ranked[i]) == score(ranked[i - 1]);
                ranked[i].Position = tied ? ranked[i - 1].Position : i + 1;
                if (i == 0)
                    continue;
                long gap = score(ranked[i]).Value - score(ranked[i - 1]).Value;
                if (counts)
                    ranked[i].CountUp = ranked[i - 1].CountDown = (int)gap;
                else
                    ranked[i].GapUp = ranked[i - 1].GapDown = TimeSpan.FromTicks(gap);
            }
            return standings;
        }

        // The laps of each pack. The crossing after a stop starts a pack, and the time stopped isn't a lap.
        private static List<List<TimeSpan>> Packs(TrainingCrossing[] flown, TimeSpan packTime)
        {
            List<List<TimeSpan>> packs = new List<List<TimeSpan>>();
            for (int i = 0; i < flown.Length; i++)
            {
                if (i == 0 || flown[i].Time - flown[i - 1].Time > packTime)
                    packs.Add(new List<TimeSpan>());
                else if (flown[i].Lap.HasValue)
                    packs.Last().Add(flown[i].Lap.Value);
            }
            return packs;
        }

        private static TimeSpan? BestRun(List<List<TimeSpan>> packs, int laps)
        {
            return packs.SelectMany(p => Enumerable.Range(0, Math.Max(0, p.Count - laps + 1)).Select(i => (TimeSpan?)TimeSpan.FromTicks(p.Skip(i).Take(laps).Sum(l => l.Ticks)))).Min();
        }

        // The crossings flown in training rounds on one day, or on the latest day with any.
        public static List<TrainingCrossing> CrossingsOn(IEnumerable<Race> races, DateTime? day, out DateTime? used)
        {
            var laps = races.Where(r => r.Valid && r.Type == EventTypes.Training).SelectMany(r => r.GetLaps(l => l.Detection != null && l.Detection.Valid))
                .Where(l => l.Pilot != null).ToArray();
            used = day?.Date ?? (laps.Any() ? laps.Max(l => l.End).Date : (DateTime?)null);
            DateTime? on = used;
            return laps.Where(l => l.End.Date == on).Select(l => new TrainingCrossing
            {
                PilotId = l.Pilot.ID,
                Time = l.End,
                Lap = l.Number > 0 ? l.Length : (TimeSpan?)null,
            }).ToList();
        }
    }
}
