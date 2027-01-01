using DB;
using DB.JSON;
using System;
using System.IO;
using Xunit;

namespace UI.Tests
{
    public class SavingTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");

        public void Dispose() { data.Delete(true); }

        [Fact]
        public void ADamagedFileIsKeptAndAFinishedOneLeavesNothingBehind()
        {
            string file = Path.Combine(data.FullName, "Race.json");
            Assert.Equal(1, new JsonIO<Pilot>().Write(file, new[] { new Pilot { ID = Guid.NewGuid(), Name = "Ådá" } }));
            Assert.Equal("Ådá", Assert.Single(new JsonIO<Pilot>().Read(file)).Name);
            Assert.Equal(new[] { file }, Directory.GetFiles(data.FullName));

            File.WriteAllText(file, File.ReadAllText(file).Substring(0, 40));
            Assert.Empty(new JsonIO<Pilot>().Read(file));
            Assert.Equal(40, new FileInfo(file + ".unreadable").Length);
        }
    }
}
