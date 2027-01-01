using ClosedXML.Excel;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Tools;

namespace Spreadsheets
{
    public class OpenSheet : ISheet
    {
        // How far GetRowText and GetColumnText look.
        private const int Reach = 256;

        private FileInfo file;
        private XLWorkbook workbook;
        private IXLWorksheet sheet;

        public void Dispose()
        {
            workbook?.Dispose();
            workbook = null;
            sheet = null;
        }

        public bool Open(FileInfo excelFile, string sheetname, bool createIfMissing = true)
        {
            try
            {
                file = excelFile;
                file.Refresh();
                workbook = excelFile.Exists ? new XLWorkbook(excelFile.FullName) : new XLWorkbook();
                sheet = workbook.Worksheets.FirstOrDefault(s => s.Name.ToLower() == sheetname.ToLower());

                if (sheet == null && createIfMissing)
                {
                    sheet = workbook.Worksheets.Add(sheetname);
                }

                if (sheet == null)
                {
                    string availableSheets = string.Join(", ", workbook.Worksheets.Select(s => s.Name));
                    Logger.Sheets.Log(this, $"Sheet '{sheetname}' not found in '{excelFile.Name}'. Available sheets: {availableSheets}", null, Logger.LogType.Error);

                    Dispose();
                    return false;
                }
                return true;
            }
            catch (Exception e)
            {
                Logger.Sheets.LogException(this, e);
                return false;
            }
        }

        public string GetText(int r, int c)
        {
            return sheet == null ? "" : Text(sheet.Cell(r, c));
        }

        private static string Text(IXLCell cell)
        {
            // Settings in the sheets are read as 1 and 0.
            XLCellValue value = cell.Value;
            return value.IsBoolean ? (value.GetBoolean() ? "1" : "0") : cell.GetFormattedString();
        }

        public void SetValue(int r, int c, object value)
        {
            try
            {
                if (sheet != null)
                {
                    sheet.Cell(r, c).Value = XLCellValue.FromObject(value);
                }
            }
            catch (Exception e)
            {
                Logger.Sheets.LogException(this, e);
            }
        }

        public void SetValues(string[][] table)
        {
            for (int r = 0; r < table.Length; r++)
            {
                string[] line = table[r];
                for (int c = 0; c < line.Length; c++)
                {
                    SetValue(r + 1, c + 1, line[c]);
                }
            }
        }

        public void SetFormula(int r, int c, string value)
        {
            try
            {
                if (sheet != null)
                {
                    sheet.Cell(r, c).FormulaA1 = value;
                }
            }
            catch (Exception e)
            {
                Logger.Sheets.LogException(this, e);
            }
        }

        // From the first cell to the last one with something in it, with the empty ones between, so that
        // counting them gives the row or column.
        private static IEnumerable<IXLCell> Cells(IXLRangeBase range)
        {
            IXLCell last = range.LastCellUsed();
            return last == null ? Enumerable.Empty<IXLCell>() : range.Cells().TakeWhile(c => !c.Equals(last)).Append(last);
        }

        public IEnumerable<string> GetRowText(int i)
        {
            return sheet == null ? Enumerable.Empty<string>() : Cells(sheet.Range(i, 1, i, Reach)).Select(Text);
        }

        public IEnumerable<string> GetColumnText(int i)
        {
            return sheet == null ? Enumerable.Empty<string>() : Cells(sheet.Range(1, i, Reach, i)).Select(Text);
        }

        public IEnumerable<string> GetColumnFormula(int i)
        {
            return sheet == null ? Enumerable.Empty<string>() : Cells(sheet.Range(1, i, Reach, i)).Select(c => c.FormulaA1);
        }

        public bool Calculate()
        {
            try
            {
                if (sheet != null)
                {
                    Logger.Sheets.Log(this, "Calculate");
                    sheet.RecalculateAllFormulas();
                    return true;
                }
            }
            catch (Exception e)
            {
                Logger.Sheets.LogException(this, e);
            }
            return false;
        }

        public bool Save()
        {
            try
            {
                if (workbook != null)
                {
                    workbook.SaveAs(file.FullName);
                    return true;
                }
                return false;
            }
            catch (Exception e)
            {
                Logger.Sheets.LogException(this, e);
                return false;
            }
        }
    }
}
