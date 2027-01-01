using Composition;
using Spreadsheets;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Tools;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class SheetTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");

        public SheetTests() { Logger.Init(data.CreateSubdirectory("log")); }

        public void Dispose()
        {
            Logger.CleanUp();
            data.Delete(true);
        }

        public static IEnumerable<object[]> Brackets()
        {
            return new DirectoryInfo(Path.Combine(System.AppContext.BaseDirectory, "formats")).GetFiles("*.xlsx").Select(f => new object[] { f.Name });
        }

        // The files carry the answers Excel worked out when they were last saved.
        [Theory]
        [MemberData(nameof(Brackets))]
        public void BracketsCalculateAsInExcel(string name)
        {
            FileInfo file = new FileInfo(Path.Combine(System.AppContext.BaseDirectory, "formats", name));
            using OpenSheet sheet = new OpenSheet();
            // Two of them have no FPVTrackside tab, so the app passes over them.
            Assert.True(sheet.Open(file, "FPVTrackside", false) || sheet.Open(file, "Sheet1", false));
            string[] Read() => Enumerable.Range(1, 120).SelectMany(r => Enumerable.Range(1, 50).Select(c => r + "," + c + "=" + sheet.GetText(r, c))).ToArray();

            string[] excel = Read();
            Assert.True(sheet.Calculate());
            Assert.Equal(excel, Read());
        }

        // Its saved date is written in a way the spreadsheet library refuses.
        [Fact]
        public void TranslationsOpenAndSave()
        {
            FileInfo file = new FileInfo(Path.Combine(AppContext.BaseDirectory, "Translations.xlsx")).CopyTo(Path.Combine(data.FullName, "Translations.xlsx"));
            Translator[] translators = TranslatorFactory.Load(file).ToArray();
            Assert.True(translators.Length > 1);
            Assert.All(translators, t => Assert.NotEmpty(t.ItemNames));
            Assert.True(TranslatorFactory.Write(translators, file));
            Assert.Equal(translators.Select(t => t.Language), TranslatorFactory.Load(file).Select(t => t.Language));
        }

        [Fact]
        public void EmptyCellsKeepTheirPlace()
        {
            FileInfo file = new FileInfo(Path.Combine(Path.GetTempPath(), Path.GetRandomFileName() + ".xlsx"));
            try
            {
                using (OpenSheet sheet = new OpenSheet())
                {
                    sheet.Open(file, "Sheet1");
                    sheet.SetValues(new[] { new[] { "Pilot", "", "Time" }, new[] { "Ada", "1", "=2+2" } });
                    sheet.SetValue(3, 3, 12);
                    Assert.True(sheet.Save());
                }
                using (OpenSheet sheet = new OpenSheet())
                {
                    Assert.False(sheet.Open(file, "Other", false));
                    Assert.True(sheet.Open(file, "sheet1", false));
                    Assert.Equal(new[] { "Pilot", "", "Time" }, sheet.GetRowText(1));
                    Assert.Equal(new[] { "Time", "=2+2", "12" }, sheet.GetColumnText(3));
                    Assert.Empty(sheet.GetRowText(4));
                }
            }
            finally
            {
                file.Delete();
            }
        }
    }
}
