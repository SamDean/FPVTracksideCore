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
