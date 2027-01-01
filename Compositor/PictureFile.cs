using SkiaSharp;
using System;
using System.IO;

namespace Composition
{
    public static class PictureFile
    {
        private const long MaxPixels = 24000000;

        // A picture from outside, decoded and written again as a JPEG no bigger than asked. So it is only a
        // picture, without what phones add to it, such as where it was taken. Null when it isn't one.
        public static byte[] Clean(byte[] file, int maxSide)
        {
            using (MemoryStream stream = new MemoryStream(file))
            using (SKCodec codec = SKCodec.Create(stream))
            {
                if (codec == null || codec.Info.Width < 1 || codec.Info.Height < 1 || (long)codec.Info.Width * codec.Info.Height > MaxPixels)
                    return null;
                using (SKBitmap picture = SKBitmap.Decode(codec))
                {
                    if (picture == null)
                        return null;
                    float scale = Math.Min(1, maxSide / (float)Math.Max(picture.Width, picture.Height));
                    SKImageInfo size = new SKImageInfo(Math.Max(1, (int)(picture.Width * scale)), Math.Max(1, (int)(picture.Height * scale)));
                    using (SKBitmap small = picture.Resize(size, SKFilterQuality.High))
                    using (SKImage ready = SKImage.FromBitmap(small))
                    using (SKData jpeg = ready.Encode(SKEncodedImageFormat.Jpeg, 88))
                        return jpeg.ToArray();
                }
            }
        }
    }
}
