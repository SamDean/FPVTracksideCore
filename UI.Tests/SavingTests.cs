using DB;
using DB.JSON;
using System;
using System.IO;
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
    }
}
