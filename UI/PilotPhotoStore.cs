using Composition;
using RaceLib;
using System.IO;
using Tools;

namespace UI
{
    // Pictures of pilots sent from a browser.
    public static class PilotPhotoStore
    {
        // False when it isn't a picture that can be used.
        public static bool Save(Pilot pilot, byte[] image)
        {
            byte[] jpeg = PictureFile.Clean(image, 1024);
            if (jpeg == null)
                return false;
            DirectoryInfo folder = Directory.CreateDirectory(IOTools.ResolveFromWorkingDirectory("pilots"));
            // By ID, so it never replaces a picture someone put there by name.
            string path = Path.Combine(folder.FullName, pilot.ID + ".jpg");
            File.WriteAllBytes(path + ".tmp", jpeg);
            File.Move(path + ".tmp", path, true);
            pilot.PhotoPath = IOTools.RelativiseToWorkingDirectory(path);
            pilot.VideoFlipped = pilot.VideoMirrored = false;
            return true;
        }
    }
}
