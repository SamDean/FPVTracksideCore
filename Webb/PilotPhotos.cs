using RaceLib;
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using Tools;

namespace Webb
{
    // Pilots' profile pictures and clips, at /pilot-photos/{pilotId}. Only files a browser can show,
    // and only for pilots in the open event, so nothing else on the PC can be asked for.
    public static class PilotPhotos
    {
        public const string Prefix = "pilot-photos";

        private static readonly Dictionary<string, string> types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".png", "image/png" }, { ".mp4", "video/mp4" },
        };

        public static bool IsVideo(FileInfo file)
        {
            return types[file.Extension].StartsWith("video/");
        }

        // Null when the pilot has none, it's missing, browsers can't show it (WMV, MKV), or it's
        // outside FPVTrackside's folder: an imported event can carry any path.
        public static FileInfo Find(Pilot pilot)
        {
            if (string.IsNullOrEmpty(pilot?.PhotoPath) || pilot.PhotoPath.Contains('\0') || !types.ContainsKey(Path.GetExtension(pilot.PhotoPath)))
                return null;
            string root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(IOTools.ResolveFromWorkingDirectory("."))) + Path.DirectorySeparatorChar;
            string path = Path.GetFullPath(IOTools.ResolveFromWorkingDirectory(pilot.PhotoPath));
            if (!path.StartsWith(root, StringComparison.Ordinal))
                return null;
            FileInfo file = new FileInfo(path);
            return file.Exists ? file : null;
        }

        // Changes with the file, so browsers can keep each version for good.
        public static string Url(Pilot pilot, FileInfo file)
        {
            return "/" + Prefix + "/" + pilot.ID + "?v=" + file.LastWriteTimeUtc.Ticks.ToString("x", CultureInfo.InvariantCulture);
        }

        public static bool TryHandle(HttpListenerContext context, string[] path, EventManager eventManager, out byte[] response)
        {
            response = null;
            if (path.Length != 2 || !path[0].Equals(Prefix, StringComparison.OrdinalIgnoreCase))
                return false;

            Guid id;
            FileInfo file = Guid.TryParse(path[1], out id) ? Find(eventManager?.Event?.Pilots.FirstOrDefault(p => p.ID == id)) : null;
            HttpListenerResponse res = context.Response;
            if (file == null)
            {
                res.StatusCode = 404;
                response = new byte[0];
                return true;
            }

            res.ContentType = types[file.Extension];
            res.AddHeader("Cache-Control", "public, max-age=31536000, immutable");
            res.AddHeader("X-Content-Type-Options", "nosniff");
            res.AddHeader("Accept-Ranges", "bytes");
            long from, to;
            if (!TryRange(context.Request.Headers["Range"], file.Length, out from, out to))
            {
                response = File.ReadAllBytes(file.FullName);
                return true;
            }

            // Safari only plays video from a server that answers ranges.
            res.StatusCode = 206;
            res.AddHeader("Content-Range", "bytes " + from + "-" + to + "/" + file.Length);
            response = new byte[to - from + 1];
            using (FileStream stream = file.Open(FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            {
                stream.Seek(from, SeekOrigin.Begin);
                stream.ReadExactly(response);
            }
            return true;
        }

        // "bytes=0-99", "bytes=100-" or "bytes=-100". Anything else gets the whole file.
        public static bool TryRange(string header, long length, out long from, out long to)
        {
            from = 0;
            to = length - 1;
            if (header == null || !header.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase) || header.Contains(','))
                return false;
            string[] parts = header.Substring(6).Split('-');
            long start, end;
            if (parts.Length != 2)
                return false;
            bool hasStart = long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out start);
            bool hasEnd = long.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out end);
            if (!hasStart && !hasEnd)
                return false;
            from = hasStart ? start : Math.Max(0, length - end);
            to = hasStart && hasEnd ? Math.Min(end, length - 1) : length - 1;
            return from <= to;
        }
    }
}
