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

        // Null without a lap. Shared on equal adjusted times.
        public int? Position { get; set; }

        // Between adjusted times. Null at the top, the bottom and without a lap.
        public TimeSpan? GapUp { get; set; }
        public TimeSpan? GapDown { get; set; }
    }

    public static class TrainingLeaderboard
    {
        public static List<TrainingStanding> Calculate(IEnumerable<Guid> pilots, IEnumerable<TrainingCrossing> crossings, IReadOnlyDictionary<Guid, TrainingPilotSettings> settings)
        {
            ILookup<Guid, TrainingCrossing> byPilot = crossings.ToLookup(c => c.PilotId);
            List<TrainingStanding> standings = pilots.Union(byPilot.Select(g => g.Key)).Select(id =>
            {
                TrainingPilotSettings mine;
                if (!settings.TryGetValue(id, out mine))
                    mine = new TrainingPilotSettings();
                TrainingCrossing[] flown = byPilot[id].OrderBy(c => c.Time).ToArray();
                TimeSpan[] laps = flown.Where(c => c.Lap.HasValue).Select(c => c.Lap.Value).ToArray();
                TimeSpan? best = laps.Any() ? laps.Min() : (TimeSpan?)null;
                return new TrainingStanding
                {
                    PilotId = id,
                    Settings = mine,
                    Laps = laps.Length,
                    Packs = CountPacks(flown, TimeSpan.FromSeconds(mine.PackTimeSeconds)),
                    Best = best,
                    Adjusted = best / mine.Scale,
                };
            }).OrderBy(s => s.Adjusted ?? TimeSpan.MaxValue).ToList();

            TrainingStanding[] ranked = standings.Where(s => s.Adjusted.HasValue).ToArray();
            for (int i = 0; i < ranked.Length; i++)
            {
                bool tied = i > 0 && ranked[i].Adjusted == ranked[i - 1].Adjusted;
                ranked[i].Position = tied ? ranked[i - 1].Position : i + 1;
                if (i > 0)
                    ranked[i].GapUp = ranked[i].Adjusted - ranked[i - 1].Adjusted;
                if (i < ranked.Length - 1)
                    ranked[i].GapDown = ranked[i + 1].Adjusted - ranked[i].Adjusted;
            }
            return standings;
        }

        private static int CountPacks(TrainingCrossing[] flown, TimeSpan packTime)
        {
            if (flown.Length == 0)
                return 0;
            return 1 + flown.Zip(flown.Skip(1), (a, b) => b.Time - a.Time).Count(gap => gap > packTime);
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
