using ClosedXML.Excel;
using ClosedXML.Excel.CalcEngine;
using ClosedXML.Excel.CalcEngine.Functions;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Spreadsheets
{
    // Excel functions that clubs use in their own bracket and points sheets and ClosedXML doesn't have.
    // It has no public way to add any, so this uses its internals. Check it when ClosedXML is updated.
    internal static class MoreFunctions
    {
        private static readonly Regex area = new Regex(@"^\$?[A-Z]{1,3}\$?[0-9]{1,7}(:\$?[A-Z]{1,3}\$?[0-9]{1,7})?$", RegexOptions.IgnoreCase);

        // Whole columns or rows.
        private static readonly Regex lines = new Regex(@"^(\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?[0-9]{1,7}:\$?[0-9]{1,7})$", RegexOptions.IgnoreCase);

        private static readonly int[] conditionRanges = Enumerable.Range(0, 128).Select(i => i * 2 + 1).Prepend(0).ToArray();

        public static XLWorkbook AddTo(XLWorkbook workbook)
        {
            FunctionRegistry functions = workbook.CalcEngine._visitor._functions;
            void Add(string name, int least, int most, CalcEngineFunction function, AllowRange ranges = AllowRange.None, params int[] marked)
            {
                if (!functions.TryGetFunc(name, out _))
                {
                    functions.RegisterFunction(name, least, most, function, FunctionFlags.Range, ranges, marked);
                }
            }

            Add("ADDRESS", 2, 5, Address);
            Add("AGGREGATE", 3, 255, Aggregate, AllowRange.All);
            Add("AVERAGEIF", 2, 3, AverageIf, AllowRange.Only, 0, 2);
            Add("AVERAGEIFS", 3, 255, (c, a) => Matching(c, a, v => v.Count == 0 ? XLError.DivisionByZero : v.Average()), AllowRange.Only, conditionRanges);
            Add("CHOOSE", 2, 255, Choose, AllowRange.Except, 0);
            Add("IFNA", 2, 2, (c, a) => One(c, a[0]) is { IsError: true } v && v.GetError() == XLError.NoValueAvailable ? a[1] : a[0]);
            Add("IFS", 2, 254, Ifs);
            Add("INDIRECT", 1, 2, Indirect);
            Add("LOOKUP", 2, 3, Lookup, AllowRange.Only, 1, 2);
            Add("MAXIFS", 3, 255, (c, a) => Matching(c, a, v => v.DefaultIfEmpty().Max()), AllowRange.Only, conditionRanges);
            Add("MINIFS", 3, 255, (c, a) => Matching(c, a, v => v.DefaultIfEmpty().Min()), AllowRange.Only, conditionRanges);
            Add("OFFSET", 3, 5, Offset, AllowRange.Only, 0);
            Add("RANK", 2, 3, (c, a) => Rank(c, a, false), AllowRange.Only, 1);
            Add("RANK.EQ", 2, 3, (c, a) => Rank(c, a, false), AllowRange.Only, 1);
            Add("RANK.AVG", 2, 3, (c, a) => Rank(c, a, true), AllowRange.Only, 1);
            Add("SMALL", 2, 2, Small, AllowRange.Only, 0);
            Add("SWITCH", 3, 254, Switch);
            Add("XLOOKUP", 3, 6, XLookup, AllowRange.Only, 1, 2);
            Add("XOR", 1, 254, Xor, AllowRange.All);
            return workbook;
        }

        private static ScalarValue One(CalcContext context, AnyValue value)
        {
            return value.TryPickSingleOrMultiValue(out ScalarValue one, out ClosedXML.Excel.CalcEngine.Array many, context) ? one : many[0, 0];
        }

        private static ClosedXML.Excel.CalcEngine.Array Many(CalcContext context, AnyValue value)
        {
            return value.TryPickSingleOrMultiValue(out ScalarValue one, out ClosedXML.Excel.CalcEngine.Array many, context) ? new ScalarArray(one, 1, 1) : many;
        }

        // False with the error to answer with. One left out is the fallback.
        private static bool Number(CalcContext context, Span<AnyValue> args, int index, double? fallback, out double number, out XLError error)
        {
            number = fallback ?? 0;
            error = default;
            if (index >= args.Length)
                return true;
            ScalarValue value = One(context, args[index]);
            if (value.IsBlank)
                return true;
            return value.ToNumber(context.Culture).TryPickT0(out number, out error);
        }

        private static bool Truth(CalcContext context, AnyValue value, out bool truth, out XLError error)
        {
            return One(context, value).TryCoerceLogicalOrBlankOrNumberOrText(out truth, out error);
        }

        private static bool Same(ScalarValue a, ScalarValue b)
        {
            return a.HaveSameType(b) && ScalarValueComparer.SortIgnoreCase.Compare(a, b) == 0;
        }

        private static AnyValue Address(CalcContext context, Span<AnyValue> args)
        {
            if (!Number(context, args, 0, null, out double row, out XLError error) || !Number(context, args, 1, null, out double column, out error) || !Number(context, args, 2, 1, out double kind, out error))
                return error;
            bool letters = true;
            if (args.Length > 3 && !One(context, args[3]).IsBlank && !Truth(context, args[3], out letters, out error))
                return error;
            if (!letters || row < 1 || row > XLHelper.MaxRowNumber || column < 1 || column > XLHelper.MaxColumnNumber || kind < 1 || kind >= 5)
                return XLError.IncompatibleValue;

            string sheet = "";
            if (args.Length > 4 && !One(context, args[4]).ToText(context.Culture).TryPickT0(out sheet, out error))
                return error;
            if (sheet != "")
            {
                sheet = (sheet.All(char.IsLetterOrDigit) ? sheet : "'" + sheet.Replace("'", "''") + "'") + "!";
            }
            return sheet + ((int)kind is 1 or 3 ? "$" : "") + XLHelper.GetColumnLetterFromNumber((int)column) + ((int)kind is 1 or 2 ? "$" : "") + (int)row;
        }

        private static AnyValue Aggregate(CalcContext context, Span<AnyValue> args)
        {
            if (!Number(context, args, 0, null, out double function, out XLError error) || !Number(context, args, 1, 0, out double ignore, out error))
                return error;

            bool nth = (int)function is 14 or 15;
            List<double> numbers = new List<double>();
            foreach (AnyValue arg in args.Slice(2, nth ? 1 : args.Length - 2))
            {
                foreach (ScalarValue value in Many(context, arg))
                {
                    if (value.IsError && (int)ignore is not (2 or 3 or 6 or 7))
                        return value.GetError();
                    if (value.IsNumber)
                        numbers.Add(value.GetNumber());
                }
            }

            if (nth)
            {
                if (args.Length != 4)
                    return XLError.IncompatibleValue;
                if (!Number(context, args, 3, null, out double k, out error))
                    return error;
                return Nth((int)function == 14 ? numbers.OrderDescending() : numbers.Order(), numbers.Count, k);
            }

            switch ((int)function)
            {
                case 1: return numbers.Count == 0 ? XLError.DivisionByZero : numbers.Average();
                case 2: return numbers.Count;
                case 4: return numbers.DefaultIfEmpty().Max();
                case 5: return numbers.DefaultIfEmpty().Min();
                case 9: return numbers.Sum();
                default: return XLError.IncompatibleValue;
            }
        }

        private static AnyValue Nth(IEnumerable<double> ordered, int count, double k)
        {
            int place = (int)Math.Ceiling(k);
            return place < 1 || place > count ? XLError.NumberInvalid : ordered.ElementAt(place - 1);
        }

        private static AnyValue Small(CalcContext context, Span<AnyValue> args)
        {
            if (!Number(context, args, 1, null, out double k, out XLError error))
                return error;
            List<double> numbers = new List<double>();
            foreach (ScalarValue value in Many(context, args[0]))
            {
                if (value.IsError)
                    return value.GetError();
                if (value.IsNumber)
                    numbers.Add(value.GetNumber());
            }
            return Nth(numbers.Order(), numbers.Count, k);
        }

        private static AnyValue Rank(CalcContext context, Span<AnyValue> args, bool average)
        {
            if (!Number(context, args, 0, null, out double number, out XLError error) || !Number(context, args, 2, 0, out double ascending, out error))
                return error;
            int before = 0, same = 0;
            foreach (ScalarValue value in Many(context, args[1]))
            {
                if (value.IsError)
                    return value.GetError();
                if (!value.IsNumber)
                    continue;
                int compared = value.GetNumber().CompareTo(number);
                before += compared == (ascending == 0 ? 1 : -1) ? 1 : 0;
                same += compared == 0 ? 1 : 0;
            }
            return same == 0 ? XLError.NoValueAvailable : before + 1 + (average ? (same - 1) / 2.0 : 0);
        }

        private static AnyValue AverageIf(CalcContext context, Span<AnyValue> args)
        {
            if (!args[0].TryPickArea(out XLRangeAddress tested, out XLError error))
                return error;
            XLRangeAddress values = tested;
            if (args.Length > 2)
            {
                if (!args[2].TryPickArea(out values, out error))
                    return error;
                // Only its first cell counts. The size is that of the range tested.
                if (!Area(values.Worksheet ?? context.Worksheet, values.FirstAddress.RowNumber, values.FirstAddress.ColumnNumber, tested.RowSpan, tested.ColumnSpan, out values))
                    return XLError.CellReference;
            }
            return Matching(context, new[] { new Reference(values), args[0], args[1] }, v => v.Count == 0 ? XLError.DivisionByZero : v.Average());
        }

        // The numbers in the first range where every following pair of a range and a condition holds.
        private static AnyValue Matching(CalcContext context, Span<AnyValue> args, Func<List<double>, AnyValue> answer)
        {
            if (args.Length % 2 == 0)
                return XLError.IncompatibleValue;
            if (!args[0].TryPickArea(out XLRangeAddress values, out XLError error))
                return error;

            List<(ReferenceArray Cells, Criteria Condition)> conditions = new List<(ReferenceArray, Criteria)>();
            for (int i = 1; i < args.Length; i += 2)
            {
                if (!args[i].TryPickArea(out XLRangeAddress tested, out error))
                    return error;
                if (tested.RowSpan != values.RowSpan || tested.ColumnSpan != values.ColumnSpan)
                    return XLError.IncompatibleValue;
                conditions.Add((new ReferenceArray(tested, context), Criteria.Create(One(context, args[i + 1]), context.Culture)));
            }

            // A whole column has a million rows, nearly all of them empty.
            int lastRow = (values.Worksheet ?? context.Worksheet).LastRowUsed()?.RowNumber() ?? 0;
            int rows = Math.Min(values.RowSpan, lastRow - values.FirstAddress.RowNumber + 1);
            ReferenceArray cells = new ReferenceArray(values, context);
            List<double> found = new List<double>();
            for (int y = 0; y < rows; y++)
            {
                for (int x = 0; x < cells.Width; x++)
                {
                    if (!conditions.All(c => c.Condition.Match(c.Cells[y, x])))
                        continue;
                    ScalarValue value = cells[y, x];
                    if (value.IsError)
                        return value.GetError();
                    if (value.IsNumber)
                        found.Add(value.GetNumber());
                }
            }
            return answer(found);
        }

        private static AnyValue Choose(CalcContext context, Span<AnyValue> args)
        {
            if (!Number(context, args, 0, null, out double index, out XLError error))
                return error;
            return index < 1 || index >= args.Length ? XLError.IncompatibleValue : args[(int)index];
        }

        private static AnyValue Ifs(CalcContext context, Span<AnyValue> args)
        {
            if (args.Length % 2 == 1)
                return XLError.IncompatibleValue;
            for (int i = 0; i < args.Length; i += 2)
            {
                if (!Truth(context, args[i], out bool truth, out XLError error))
                    return error;
                if (truth)
                    return args[i + 1];
            }
            return XLError.NoValueAvailable;
        }

        private static AnyValue Switch(CalcContext context, Span<AnyValue> args)
        {
            ScalarValue wanted = One(context, args[0]);
            if (wanted.IsError)
                return wanted.GetError();
            for (int i = 1; i + 1 < args.Length; i += 2)
            {
                if (Same(wanted, One(context, args[i])))
                    return args[i + 1];
            }
            return args.Length % 2 == 0 ? args[^1] : XLError.NoValueAvailable;
        }

        private static AnyValue Xor(CalcContext context, Span<AnyValue> args)
        {
            bool odd = false, any = false;
            foreach (AnyValue arg in args)
            {
                foreach (ScalarValue value in Many(context, arg))
                {
                    if (value.IsError)
                        return value.GetError();
                    if (value.IsLogical || value.IsNumber)
                    {
                        any = true;
                        odd ^= value.IsLogical ? value.GetLogical() : value.GetNumber() != 0;
                    }
                }
            }
            return any ? odd : XLError.IncompatibleValue;
        }

        private static AnyValue Indirect(CalcContext context, Span<AnyValue> args)
        {
            if (!One(context, args[0]).ToText(context.Culture).TryPickT0(out string text, out XLError error))
                return error;
            XLWorksheet sheet = context.Worksheet;
            int end = text.LastIndexOf('!');
            if (end >= 0)
            {
                string name = text.Substring(0, end);
                if (name.Length > 1 && name[0] == '\'' && name[^1] == '\'')
                {
                    name = name.Substring(1, name.Length - 2).Replace("''", "'");
                }
                if (!context.Workbook.TryGetWorksheet(name, out IXLWorksheet named))
                    return XLError.CellReference;
                sheet = (XLWorksheet)named;
            }
            string address = text.Substring(end + 1).Trim();
            if (address.Contains(':') && lines.IsMatch(address))
            {
                string[] sides = address.Replace("$", "").Split(':');
                address = char.IsDigit(sides[0][0]) ? "A" + sides[0] + ":" + XLHelper.GetColumnLetterFromNumber(XLHelper.MaxColumnNumber) + sides[1] : sides[0] + "1:" + sides[1] + XLHelper.MaxRowNumber;
            }
            if (!area.IsMatch(address))
            {
                IXLDefinedName name = null;
                if (!sheet.DefinedNames.TryGetValue(address, out name) && !context.Workbook.DefinedNames.TryGetValue(address, out name))
                    return XLError.CellReference;
                return name.Ranges.Count == 1 ? new Reference((XLRangeAddress)name.Ranges.First().RangeAddress) : XLError.CellReference;
            }
            XLRangeAddress range = new XLRangeAddress(sheet, address);
            return range.IsValid ? new Reference(range.Normalize()) : XLError.CellReference;
        }

        private static AnyValue Offset(CalcContext context, Span<AnyValue> args)
        {
            if (!args[0].TryPickArea(out XLRangeAddress from, out XLError error))
                return error;
            if (!Number(context, args, 1, 0, out double down, out error) || !Number(context, args, 2, 0, out double right, out error)
                || !Number(context, args, 3, from.RowSpan, out double height, out error) || !Number(context, args, 4, from.ColumnSpan, out double width, out error))
                return error;
            return Area(from.Worksheet ?? context.Worksheet, from.FirstAddress.RowNumber + (int)down, from.FirstAddress.ColumnNumber + (int)right, (int)height, (int)width, out XLRangeAddress to)
                ? new Reference(to)
                : XLError.CellReference;
        }

        private static bool Area(XLWorksheet sheet, int row, int column, int height, int width, out XLRangeAddress range)
        {
            range = default;
            if (row < 1 || column < 1 || height < 1 || width < 1 || row + height - 1 > XLHelper.MaxRowNumber || column + width - 1 > XLHelper.MaxColumnNumber)
                return false;
            range = new XLRangeAddress(new XLAddress(sheet, row, column, false, false), new XLAddress(sheet, row + height - 1, column + width - 1, false, false));
            return true;
        }

        // The last one that isn't greater. Errors are passed over, which sheets use to find the last match.
        private static AnyValue Lookup(CalcContext context, Span<AnyValue> args)
        {
            ScalarValue wanted = One(context, args[0]);
            if (wanted.IsError)
                return wanted.GetError();
            ClosedXML.Excel.CalcEngine.Array searched = Many(context, args[1]);
            bool across = searched.Width > searched.Height;
            int found = -1;
            for (int i = 0; i < (across ? searched.Width : searched.Height); i++)
            {
                ScalarValue value = across ? searched[0, i] : searched[i, 0];
                if (value.HaveSameType(wanted) && ScalarValueComparer.SortIgnoreCase.Compare(value, wanted) <= 0)
                {
                    found = i;
                }
            }
            if (found < 0)
                return XLError.NoValueAvailable;
            if (args.Length == 2)
                return (across ? searched[searched.Height - 1, found] : searched[found, searched.Width - 1]).ToAnyValue();
            return At(Many(context, args[2]), found);
        }

        // shortcut: only exact matches from the first one on, answering with one cell. Other ways of matching give #VALUE!.
        private static AnyValue XLookup(CalcContext context, Span<AnyValue> args)
        {
            if (!Number(context, args, 4, 0, out double match, out XLError error) || !Number(context, args, 5, 1, out double direction, out error))
                return error;
            if (match != 0 || direction != 1)
                return XLError.IncompatibleValue;
            ScalarValue wanted = One(context, args[0]);
            int i = 0;
            foreach (ScalarValue value in Many(context, args[1]))
            {
                if (Same(value, wanted))
                    return At(Many(context, args[2]), i);
                i++;
            }
            return args.Length > 3 && !args[3].IsBlank ? args[3] : XLError.NoValueAvailable;
        }

        private static AnyValue At(ClosedXML.Excel.CalcEngine.Array line, int index)
        {
            if (line.Width > 1 && line.Height > 1)
                return XLError.IncompatibleValue;
            if (index >= line.Width * line.Height)
                return XLError.CellReference;
            return (line.Width > 1 ? line[0, index] : line[index, 0]).ToAnyValue();
        }
    }
}
