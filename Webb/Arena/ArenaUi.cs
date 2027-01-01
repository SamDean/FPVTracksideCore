using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Text;
using Webb.Seeder;

namespace Webb.Arena
{
    // Serves the arena web app (ArenaUI, a Nuxt build embedded in this DLL) at /arena, the way
    // SeederUi serves /seeder. Everything the page does goes through /api/v1.
    public static class ArenaUi
    {
        public const string Prefix = "arena";
        private const string ResourcePrefix = "Webb.ArenaUI/";

        private static readonly Lazy<Dictionary<string, string>> files = new Lazy<Dictionary<string, string>>(() =>
            typeof(ArenaUi).Assembly.GetManifestResourceNames()
                .Where(name => name.StartsWith(ResourcePrefix, StringComparison.Ordinal))
                .ToDictionary(name => name.Substring(ResourcePrefix.Length).Replace('\\', '/'), StringComparer.OrdinalIgnoreCase));

        public static bool IsBuilt { get { return files.Value.ContainsKey("index.html"); } }

        private static readonly ConcurrentDictionary<string, byte[]> packedFiles = new ConcurrentDictionary<string, byte[]>();

        private static byte[] Read(string resource)
        {
            using Stream stream = typeof(ArenaUi).Assembly.GetManifestResourceStream(resource);
            using MemoryStream copy = new MemoryStream();
            stream.CopyTo(copy);
            return copy.ToArray();
        }

        public static bool TryHandle(HttpListenerContext context, string[] path, out byte[] response)
        {
            response = null;
            if (path.Length == 0 || !path[0].Equals(Prefix, StringComparison.OrdinalIgnoreCase))
                return false;

            HttpListenerResponse res = context.Response;

            // The page's own links are relative to "/arena/".
            if (path.Length == 1 && !context.Request.Url.AbsolutePath.EndsWith("/"))
            {
                res.StatusCode = 301;
                res.RedirectLocation = "/" + Prefix + "/";
                response = new byte[0];
                return true;
            }

            if (!IsBuilt)
            {
                res.StatusCode = 503;
                res.ContentType = "text/html; charset=utf-8";
                response = Encoding.UTF8.GetBytes("<!doctype html><meta charset=utf-8><title>FPVTrackside</title><h1>Arena page not built</h1><p>Run <code>npm ci &amp;&amp; npm run generate</code> in <code>ArenaUI/</code> and rebuild, or use a release build.</p>");
                return true;
            }

            string wanted = string.Join("/", path.Skip(1));
            string resource;
            if (!files.Value.TryGetValue(wanted, out resource) && !files.Value.TryGetValue((wanted + "/index.html").TrimStart('/'), out resource))
            {
                // A missing file is a 404. Anything else is a page the app finds itself, like /replay/<id>.
                if (Path.HasExtension(wanted))
                {
                    res.StatusCode = 404;
                    response = new byte[0];
                    return true;
                }
                wanted = "";
                resource = files.Value.ContainsKey("200.html") ? files.Value["200.html"] : files.Value["index.html"];
            }

            string type = Path.GetExtension(resource).ToLowerInvariant();
            bool packed = type is ".js" or ".css" or ".html" or ".json" or ".svg" && Packing.IsAccepted(context);
            response = packed ? packedFiles.GetOrAdd(resource, name => Packing.Pack(Read(name), CompressionLevel.Optimal)) : Read(resource);
            Packing.SetHeaders(res, packed);
            res.ContentType = SeederUi.ContentType(type);
            // Hashed build files never change. Pages must always be fresh.
            res.AddHeader("Cache-Control", wanted.StartsWith("_nuxt/") || wanted.StartsWith("_fonts/") ? "public, max-age=31536000, immutable" : "no-cache");
            return true;
        }
    }
}
