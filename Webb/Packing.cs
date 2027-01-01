using System;
using System.IO;
using System.IO.Compression;
using System.Net;

namespace Webb
{
    // Sends less over a busy venue network.
    internal static class Packing
    {
        public static bool IsAccepted(HttpListenerContext context)
        {
            return (context.Request.Headers["Accept-Encoding"] ?? "").Contains("gzip", StringComparison.OrdinalIgnoreCase);
        }

        public static byte[] Pack(byte[] bytes, CompressionLevel level)
        {
            using MemoryStream packed = new MemoryStream();
            using (GZipStream zip = new GZipStream(packed, level))
            {
                zip.Write(bytes);
            }
            return packed.ToArray();
        }

        public static void SetHeaders(HttpListenerResponse response, bool packed)
        {
            response.AddHeader("Vary", "Accept-Encoding");
            if (packed)
                response.AddHeader("Content-Encoding", "gzip");
        }
    }
}
