using ImageServer;
using System;
using System.Linq;
using UI.Video;
using Xunit;

namespace UI.Tests
{
    public class RecordingsTests
    {
        private static readonly DateTime start = new DateTime(2026, 10, 11, 9, 0, 0);

        private static VideoConfig Part(string file, double from, double to)
        {
            return new VideoConfig { FilePath = file, FrameTimes = new[] { from, to }.Select((s, i) => new FrameTime { Frame = i + 1, Time = start.AddSeconds(s) }).ToArray() };
        }

        [Theory]
        [InlineData(null, "0.mp4 1.mp4")]
        [InlineData(5.0, "0.mp4 1.mp4")]
        [InlineData(15.0, "0.mp4 1_2.mp4")]
        [InlineData(40.0, "0_2.mp4 1_2.mp4")]
        [InlineData(99.0, "0_2.mp4 1_2.mp4")]
        public void PicksTheRecordingOfEachCameraForATime(double? seconds, string expected)
        {
            // The second camera dropped out from 10 to 12. The race was stopped from 20 to 30.
            VideoConfig[] recordings = { Part(@"C:\events\race\1_2.mp4", 12, 50), Part("/events/race/0.mp4", 0, 20), Part(@"C:\events\race\1.mp4", 0, 10), Part("/events/race/0_2.mp4", 30, 50) };
            var chosen = VideoManager.RecordingsAt(recordings, seconds.HasValue ? start.AddSeconds(seconds.Value) : null);
            Assert.Equal(expected, string.Join(" ", chosen.Select(c => c.FilePath.Split('/', '\\').Last()).OrderBy(f => f)));
        }
    }
}
