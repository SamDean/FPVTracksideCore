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

        // Those ClosedXML lacks. The answers are Excel's.
        [Theory]
        [InlineData("IFNA(VLOOKUP(\"zz\",D1:E4,2,FALSE),\"none\")", "none")]
        [InlineData("IFNA(A1,9)", "1")]
        [InlineData("_xlfn.IFS(A1>5,\"a\",TRUE,\"b\")", "b")]
        [InlineData("SWITCH(A1,1,\"one\",\"other\")", "one")]
        [InlineData("SWITCH(\"B\",\"a\",1,\"b\",2)", "2")]
        [InlineData("CHOOSE(2,\"x\",\"y\")", "y")]
        [InlineData("SUM(CHOOSE(2,A1:C1,A2:C2))", "15")]
        [InlineData("LOOKUP(2.5,A1:C1,A2:C2)", "5")]
        [InlineData("LOOKUP(\"cat\",D1:D4,E1:E4)", "3")]
        [InlineData("XLOOKUP(\"b\",D1:D4,E1:E4)", "2")]
        [InlineData("XLOOKUP(\"z\",D1:D4,E1:E4,\"none\")", "none")]
        [InlineData("OFFSET(A1,1,1)", "5")]
        [InlineData("SUM(OFFSET(A1,0,0,2,1))", "5")]
        [InlineData("SUM(OFFSET(B2,-1,-1,,2))", "3")]
        [InlineData("INDIRECT(\"B2\")", "5")]
        [InlineData("INDIRECT(\"A\"&2)", "4")]
        [InlineData("SUM(INDIRECT(\"'Sheet1'!$A$1:$C$1\"))", "6")]
        [InlineData("ADDRESS(1,2)", "$B$1")]
        [InlineData("ADDRESS(3,28,4)", "AB3")]
        [InlineData("ADDRESS(1,1,1,TRUE,\"Heat 1\")", "'Heat 1'!$A$1")]
        [InlineData("INDIRECT(ADDRESS(2,3))", "6")]
        [InlineData("SUM(INDIRECT(\"E:E\"))", "10")]
        [InlineData("COUNTIF(INDIRECT(\"'Sheet1'!$D:$D\"),\"b\")", "1")]
        [InlineData("SUM(INDIRECT(\"2:2\"))", "24")]
        [InlineData("IFERROR(INDIRECT(\"Nowhere\"),\"none\")", "none")]
        [InlineData("RANK(A1,A1:C1)", "3")]
        [InlineData("RANK(A1,A1:C1,1)", "1")]
        [InlineData("RANK.EQ(B1,A1:C1,0)", "2")]
        [InlineData("RANK.AVG(7,G1:G3)", "1.5")]
        [InlineData("RANK(7,G1:G3)", "1")]
        [InlineData("SMALL(A1:C1,2)", "2")]
        [InlineData("AVERAGEIF(A1:C1,\">1\")", "2.5")]
        [InlineData("AVERAGEIF(D1:D4,\"b\",E1)", "2")]
        [InlineData("AVERAGEIFS(E1:E4,E1:E4,\">1\",D1:D4,\"<>d\")", "2.5")]
        [InlineData("MAXIFS(A2:C2,A1:C1,\"<3\")", "5")]
        [InlineData("MAXIFS(E:E,D:D,\"a*\")", "1")]
        [InlineData("MINIFS(A2:C2,A1:C1,\">1\")", "5")]
        [InlineData("AGGREGATE(14,6,A1:C1,1)", "3")]
        [InlineData("AGGREGATE(15,6,A1:C1,2)", "2")]
        [InlineData("AGGREGATE(9,6,A1:C1,H1)", "6")]
        [InlineData("XOR(TRUE,FALSE)", "1")]
        [InlineData("XOR(TRUE,TRUE)", "0")]
        [InlineData("IF(ISERROR(SMALL(A1:C1,9)),\"few\",\"\")", "few")]
        public void OtherFunctionsGiveExcelsAnswers(string formula, string answer)
        {
            using OpenSheet sheet = new OpenSheet();
            sheet.Open(new FileInfo(Path.Combine(data.FullName, "new.xlsx")), "Sheet1");
            for (int i = 0; i < 6; i++) sheet.SetValue(1 + i / 3, 1 + i % 3, i + 1);
            for (int i = 0; i < 4; i++) sheet.SetValue(i + 1, 4, "abcd".Substring(i, 1));
            // Worked out themselves, and further on than the formula that asks for them.
            for (int i = 0; i < 4; i++) sheet.SetFormula(i + 1, 5, "ROW()*COUNT(J" + (i + 20) + ")");
            for (int i = 0; i < 4; i++) sheet.SetFormula(i + 20, 10, "1+" + i);
            foreach ((int row, int points) in new[] { (1, 7), (2, 7), (3, 2) }) sheet.SetValue(row, 7, points);
            sheet.SetFormula(1, 8, "1/0");
            sheet.SetFormula(9, 9, formula);
            Assert.True(sheet.Calculate());
            Assert.Equal(answer, sheet.GetText(9, 9));
        }

        [Fact]
        public void IndirectFindsNamedRanges()
        {
            FileInfo file = new FileInfo(Path.Combine(data.FullName, "names.xlsx"));
            using (ClosedXML.Excel.XLWorkbook workbook = new ClosedXML.Excel.XLWorkbook())
            {
                var points = workbook.AddWorksheet("Points");
                points.Cell(1, 1).Value = 7;
                points.Cell(2, 1).Value = 5;
                workbook.DefinedNames.Add("Heat_1", points.Range("A1:A2"));
                workbook.SaveAs(file.FullName);
            }
            using OpenSheet sheet = new OpenSheet();
            Assert.True(sheet.Open(file, "Results"));
            sheet.SetFormula(1, 1, "SUM(INDIRECT(\"Heat_\"&1))");
            Assert.True(sheet.Calculate());
            Assert.Equal("12", sheet.GetText(1, 1));
        }

        // A bracket can work things out on another tab, from results on the first.
        [Fact]
        public void FormulasOnOtherTabsAreWorkedOutToo()
        {
            FileInfo file = new FileInfo(Path.Combine(data.FullName, "tabs.xlsx"));
            using (OpenSheet results = new OpenSheet())
            {
                results.Open(file, "FPVTrackside");
                results.SetValue(1, 1, 2);
                results.Save();
            }
            using (OpenSheet other = new OpenSheet())
            {
                other.Open(file, "Working out");
                other.SetFormula(1, 1, "FPVTrackside!A1*10");
                other.Save();
            }
            using OpenSheet sheet = new OpenSheet();
            Assert.True(sheet.Open(file, "FPVTrackside", false));
            sheet.SetFormula(1, 2, "'Working out'!A1+1");
            sheet.SetFormula(1, 3, "INDIRECT(\"'Working out'!A1\")");
            Assert.True(sheet.Calculate());
            Assert.Equal(("21", "20"), (sheet.GetText(1, 2), sheet.GetText(1, 3)));

            sheet.SetValue(1, 1, 5);
            Assert.True(sheet.Calculate());
            Assert.Equal(("51", "50"), (sheet.GetText(1, 2), sheet.GetText(1, 3)));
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
