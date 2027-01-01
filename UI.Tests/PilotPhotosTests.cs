using RaceLib;
using System;
using System.IO;
using Tools;
using Webb;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class PilotPhotosTests
    {
        [Theory]
        [InlineData("bytes=0-99", 0, 99)]
        [InlineData("bytes=100-", 100, 999)]
        [InlineData("bytes=-100", 900, 999)]
        [InlineData("bytes=0-5000", 0, 999)]
        public void AnswersTheRangeAskedFor(string header, long from, long to)
        {
            Assert.True(PilotPhotos.TryRange(header, 1000, out long start, out long end));
            Assert.Equal((from, to), (start, end));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("bytes=-")]
        [InlineData("bytes=5000-")]
        [InlineData("bytes=9-1")]
        [InlineData("bytes=0-1,5-9")]
        [InlineData("lines=0-9")]
        public void SendsTheWholeFileForAnyOtherRange(string header)
        {
            Assert.False(PilotPhotos.TryRange(header, 1000, out _, out _));
        }

        [Fact]
        public void OnlyFindsPicturesAndClipsThatExist()
        {
            DirectoryInfo previous = IOTools.WorkingDirectory;
            DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
            IOTools.WorkingDirectory = data;
            try
            {
                data.CreateSubdirectory("pilots");
                foreach (string name in new[] { "a.JPG", "a.mp4", "a.mkv", "a.json" })
                    File.WriteAllText(Path.Combine(data.FullName, "pilots", name), "x");

                Pilot With(string path) => new Pilot { PhotoPath = path };
                Assert.NotNull(PilotPhotos.Find(With("pilots/a.JPG")));
                Assert.True(PilotPhotos.IsVideo(PilotPhotos.Find(With("pilots/a.mp4"))));
                Assert.Null(PilotPhotos.Find(With("pilots/a.mkv")));
                Assert.Null(PilotPhotos.Find(With("pilots/a.json")));
                Assert.Null(PilotPhotos.Find(With("pilots/gone.png")));
                Assert.NotNull(PilotPhotos.Find(With(Path.Combine(data.FullName, "pilots", "a.JPG"))));
                DirectoryInfo beside = Directory.CreateDirectory(data.FullName + "-beside");
                try
                {
                    File.WriteAllText(Path.Combine(beside.FullName, "b.png"), "x");
                    Assert.Null(PilotPhotos.Find(With(Path.Combine(beside.FullName, "b.png"))));
                    Assert.Null(PilotPhotos.Find(With("../" + beside.Name + "/b.png")));
                    Assert.Null(PilotPhotos.Find(With("//elsewhere/share/b.png")));
                }
                finally
                {
                    beside.Delete(true);
                }
                Assert.Null(PilotPhotos.Find(With("pilots/\0a.png")));
                Assert.Null(PilotPhotos.Find(With(null)));
                Assert.Null(PilotPhotos.Find(null));
            }
            finally
            {
                IOTools.WorkingDirectory = previous;
                data.Delete(true);
            }
        }
    }
}
