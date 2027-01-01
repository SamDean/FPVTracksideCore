using DB;
using DB.JSON;
using System;
using System.IO;
using System.Linq;
using Tools;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class SavingTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");

        public SavingTests() { Logger.Init(data.CreateSubdirectory("log")); }

        public void Dispose()
        {
            Logger.CleanUp();
            data.Delete(true);
        }

        [Fact]
        public void ADamagedFileIsKeptAndAFinishedOneLeavesNothingBehind()
        {
            string file = Path.Combine(data.FullName, "Race.json");
            Assert.Equal(1, new JsonIO<Pilot>().Write(file, new[] { new Pilot { ID = Guid.NewGuid(), Name = "Ådá" } }));
            Assert.Equal("Ådá", Assert.Single(new JsonIO<Pilot>().Read(file)).Name);
            Assert.Equal(new[] { file }, Directory.GetFiles(data.FullName));

            File.WriteAllText(file, "[ { \"ID\": \"cut sh");
            Assert.Empty(new JsonIO<Pilot>().Read(file));
            Assert.Equal("[ { \"ID\": \"cut sh", File.ReadAllText(file + ".unreadable"));
        }

        [Fact]
        public void ResultsAreReplacedInTheirRacesFolder()
        {
            ResultCollection results = new ResultCollection(data.CreateSubdirectory("event"));
            Guid race = Guid.NewGuid();
            Result[] two = { new Result { ID = Guid.NewGuid(), Race = race, Points = 10 }, new Result { ID = Guid.NewGuid(), Race = race, Points = 7 } };
            Assert.True(results.Insert(two));
            Assert.True(results.Upsert(new Result { ID = two[0].ID, Race = race, Points = 3 }));
            Assert.Equal(new[] { 3, 7 }, results.All().Select(r => r.Points).Order());
            Assert.Equal(race.ToString(), Assert.Single(results.Directory.GetDirectories()).Name);

            Assert.True(results.Delete(two.Take(1)));
            Assert.Equal(7, Assert.Single(results.All()).Points);
            Assert.True(results.Delete(two.Skip(1)));
            Assert.Empty(results.All());
        }
    }
}
