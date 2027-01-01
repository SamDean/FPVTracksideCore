using RaceLib;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Tools;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class TrainingTests
    {
        private static readonly Guid alex = Guid.NewGuid();
        private static readonly Guid sam = Guid.NewGuid();
        private static readonly Guid kit = Guid.NewGuid();
        private static readonly DateTime start = new DateTime(2026, 10, 11, 9, 0, 0);

        // Crossings at these seconds. The first starts the first lap.
        private static IEnumerable<TrainingCrossing> Fly(Guid pilot, params double[] seconds)
        {
            return seconds.Select((s, i) => new TrainingCrossing { PilotId = pilot, Time = start.AddSeconds(s), Lap = i == 0 ? null : TimeSpan.FromSeconds(s - seconds[i - 1]) });
        }

        private static List<TrainingStanding> Calculate(IEnumerable<TrainingCrossing> crossings, params (Guid Pilot, double Scale, int PackTime)[] settings)
        {
            return TrainingLeaderboard.Calculate(new[] { alex, sam, kit }, crossings, settings.ToDictionary(s => s.Pilot, s => new TrainingPilotSettings { Scale = s.Scale, PackTimeSeconds = s.PackTime }));
        }

        [Fact]
        public void RanksByTheLapDividedByTheScale()
        {
            var board = Calculate(Fly(alex, 0, 22).Concat(Fly(sam, 0, 26)).Concat(Fly(kit, 0, 30)), (sam, 1.3, 120));

            Assert.Equal(new[] { sam, alex, kit }, board.Select(s => s.PilotId));
            Assert.Equal(TimeSpan.FromSeconds(26), board[0].Best);
            Assert.Equal(TimeSpan.FromSeconds(20), board[0].Adjusted);
            Assert.Null(board[0].GapUp);
            Assert.Equal(TimeSpan.FromSeconds(2), board[0].GapDown);
            Assert.Equal(TimeSpan.FromSeconds(2), board[1].GapUp);
            Assert.Equal(TimeSpan.FromSeconds(8), board[1].GapDown);
            Assert.Null(board[2].GapDown);
        }

        [Fact]
        public void CountsAPackForEachGapLongerThanThePilotsPackTime()
        {
            double[] flown = { 0, 25, 50, 250, 275, 375, 400 };
            var board = Calculate(Fly(alex, flown).Concat(Fly(sam, flown)), (sam, 1, 90));

            Assert.Equal(2, board.Single(s => s.PilotId == alex).Packs);
            Assert.Equal(3, board.Single(s => s.PilotId == sam).Packs);
        }

        [Fact]
        public void AGapOfExactlyThePackTimeIsNotANewPack()
        {
            Assert.Equal(1, Calculate(Fly(alex, 0, 120)).Single(s => s.PilotId == alex).Packs);
        }

        [Fact]
        public void PilotsWithoutALapComeLastWithNoPosition()
        {
            var board = Calculate(Fly(kit, 0, 22).Concat(Fly(sam, 0)));

            Assert.Equal(kit, board[0].PilotId);
            Assert.All(board.Skip(1), s => { Assert.Null(s.Position); Assert.Null(s.Best); Assert.Null(s.GapUp); });
            Assert.Equal(1, board.Single(s => s.PilotId == sam).Packs);
            Assert.Equal(0, board.Single(s => s.PilotId == alex).Packs);
        }

        [Fact]
        public void EqualTimesShareAPosition()
        {
            var board = Calculate(Fly(alex, 0, 22).Concat(Fly(sam, 0, 22)).Concat(Fly(kit, 0, 23)));
            Assert.Equal(new int?[] { 1, 1, 3 }, board.Select(s => s.Position));
        }

        [Fact]
        public void TheTimeSpentChangingPacksIsNotALap()
        {
            var me = Calculate(Fly(alex, 0, 25, 50, 250, 275)).Single(s => s.PilotId == alex);
            Assert.Equal((3, 2), (me.Laps, me.Packs));
        }

        private static List<TrainingStanding> Ranked(IEnumerable<TrainingCrossing> crossings, TrainingRankBy by, int laps = 3)
        {
            var settings = new Dictionary<Guid, TrainingPilotSettings> { { sam, new TrainingPilotSettings { Scale = 1.5 } } };
            return TrainingLeaderboard.Calculate(new[] { alex, sam, kit }, crossings, settings, new TrainingRanking { RankBy = by, Laps = laps });
        }

        [Fact]
        public void RanksByTheFastestLapsInARowWithinAPack()
        {
            // Alex's two fastest pairs are split by a change of pack. Kit never flew three.
            var board = Ranked(Fly(alex, 0, 30, 50, 250, 270, 300, 330).Concat(Fly(sam, 0, 30, 60, 90)).Concat(Fly(kit, 0, 10, 20)), TrainingRankBy.BestLaps);

            Assert.Equal(new[] { sam, alex, kit }, board.Select(s => s.PilotId));
            Assert.Equal((TimeSpan.FromSeconds(90), TimeSpan.FromSeconds(60)), (board[0].BestRun.Value, board[0].AdjustedRun.Value));
            Assert.Equal(TimeSpan.FromSeconds(80), board[1].BestRun);
            Assert.Equal(TimeSpan.FromSeconds(20), board[1].GapUp);
            Assert.Null(board[2].Position);
        }

        [Fact]
        public void RanksByHowMuchWasFlownWithoutTheHandicap()
        {
            var flown = Fly(alex, 0, 30, 60, 90).Concat(Fly(sam, 0, 30, 250, 280, 500)).Concat(Fly(kit, 0, 31, 62, 93)).ToArray();

            var laps = Ranked(flown, TrainingRankBy.MostLaps);
            Assert.Equal(new[] { alex, kit, sam }, laps.Select(s => s.PilotId));
            Assert.Equal(new int?[] { 1, 1, 3 }, laps.Select(s => s.Position));
            Assert.Equal((0, 1), (laps[1].CountUp.Value, laps[1].CountDown.Value));
            Assert.Null(laps[1].GapUp);

            var packs = Ranked(flown, TrainingRankBy.MostPacks);
            Assert.Equal((sam, 3, 2), (packs[0].PilotId, packs[0].Packs, packs[0].CountDown.Value));
        }

        [Fact]
        public void OnlyAnOrganiserTakesAChannelFromSomeone()
        {
            DirectoryInfo previous = IOTools.WorkingDirectory;
            DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
            IOTools.WorkingDirectory = data;
            Logger.Init(data.CreateSubdirectory("log"));
            try
            {
                DatabaseFactory.Init(new DB.DatabaseFactory(data, data.CreateSubdirectory("events")));
                // The middle one is too close to both others to fly beside them.
                Channel low = Channel.AllChannels.First(c => Channel.AllChannels.Any(m => m.Frequency > c.Frequency && m.InterferesWith(c) && Channel.AllChannels.Any(h => h.InterferesWith(m) && !h.InterferesWith(c))));
                Channel middle = Channel.AllChannels.First(m => m.Frequency > low.Frequency && m.InterferesWith(low) && Channel.AllChannels.Any(h => h.InterferesWith(m) && !h.InterferesWith(low)));
                Channel high = Channel.AllChannels.First(h => h.InterferesWith(middle) && !h.InterferesWith(low));
                TrainingSession.Prepare(new Event { ID = Guid.NewGuid(), Channels = new[] { low, middle, high } }, e => { using (IDatabase db = DatabaseFactory.Open(Guid.Empty)) db.Insert(e); });

                using var events = new EventManager(new Profile(data, "Test"));
                using var queue = new WorkQueue("Training test");
                var work = new WorkSet();
                using var loaded = new System.Threading.ManualResetEventSlim();
                events.LoadEvent(work, queue, TrainingSession.EventId);
                events.LoadRaces(work, queue);
                queue.Enqueue(work, "done", loaded.Set);
                Assert.True(loaded.Wait(TimeSpan.FromSeconds(10)));
                Pilot[] pilots = new[] { "Alex", "Kit", "Robin" }.Select(n => Pilot.CreateFromName(n)).ToArray();
                foreach (Pilot p in pilots)
                    events.AddPilot(p, low);
                string Flying() => string.Join(" ", events.RaceManager.CurrentRace.PilotChannelsSafe.Select(pc => pc.Pilot.Name + "@" + pc.Channel.Frequency).OrderBy(s => s));

                Assert.Null(events.Training.Seat(low, pilots[0], true));
                Assert.Null(events.Training.Seat(high, pilots[1], true));
                string before = Flying();
                Assert.Equal(pilots[1], events.Training.Seat(high, pilots[2], true));
                // Alex is on one side of it, but Kit is on the other.
                Assert.Equal(pilots[1], events.Training.Seat(middle, pilots[0], true));
                Assert.Equal(before, Flying());

                // Nor does freeing a channel empty the ones beside it.
                Assert.Null(events.Training.Seat(middle, null, true));
                Assert.Equal(before, Flying());

                // While paused there is no race going on, but the channels are still theirs.
                Race race = events.RaceManager.CurrentRace;
                race.Start = DateTime.Now.AddMinutes(-1);
                race.End = DateTime.Now;
                Assert.Equal(pilots[1], events.Training.Seat(high, pilots[2], true));
                Assert.NotSame(race, events.RaceManager.CurrentRace);
                Assert.Equal(before, Flying());

                Assert.Null(events.Training.Seat(high, pilots[2]));
                Assert.DoesNotContain("Kit", Flying());
            }
            finally
            {
                Logger.CleanUp();
                IOTools.WorkingDirectory = previous;
                data.Delete(true);
            }
        }

        [Fact]
        public void SettingsAreKeptAndChangeOneAtATime()
        {
            DirectoryInfo previous = IOTools.WorkingDirectory;
            DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
            IOTools.WorkingDirectory = data;
            try
            {
                Assert.Empty(TrainingSettings.Read());
                TrainingSettings.Change(sam, 1.3, null);
                TrainingSettings.Change(sam, null, 150);
                Assert.Equal(1.3, TrainingSettings.Read()[sam].Scale);
                Assert.Equal(150, TrainingSettings.Read()[sam].PackTimeSeconds);
            }
            finally
            {
                IOTools.WorkingDirectory = previous;
                data.Delete(true);
            }
        }
    }
}
