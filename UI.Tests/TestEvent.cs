using RaceLib;
using System;
using System.IO;
using System.Linq;
using Tools;
using Xunit;

namespace UI.Tests
{
    // A new race event with pilots, in a folder of its own.
    internal static class TestEvent
    {
        public static void Open(int pilots, Action<EventManager, Pilot[]> test, int channels = 4, string sheet = null)
        {
            DirectoryInfo previous = IOTools.WorkingDirectory;
            DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
            IOTools.WorkingDirectory = data;
            Logger.Init(data.CreateSubdirectory("log"));
            try
            {
                if (sheet != null)
                    File.Copy(Path.Combine(AppContext.BaseDirectory, "formats", sheet), Path.Combine(data.CreateSubdirectory("formats").FullName, sheet));
                DatabaseFactory.Init(new DB.DatabaseFactory(data, data.CreateSubdirectory("events")));
                Event ev = new Event { ID = Guid.NewGuid(), Name = "Rounds", EventType = EventTypes.Race, Laps = 3, Channels = channels == 4 ? Channel.RaceBand.Where((c, i) => i % 2 == 0).ToArray() : Channel.RaceBand.Take(channels).ToArray() };
                using (IDatabase db = DatabaseFactory.Open(Guid.Empty))
                    db.Insert(ev);

                using var events = new EventManager(new Profile(data, "Test"));
                using var queue = new WorkQueue("Rounds test");
                var work = new WorkSet();
                using var loaded = new System.Threading.ManualResetEventSlim();
                events.LoadEvent(work, queue, ev.ID);
                events.LoadRaces(work, queue);
                queue.Enqueue(work, "done", loaded.Set);
                Assert.True(loaded.Wait(TimeSpan.FromSeconds(10)));

                Pilot[] added = Enumerable.Range(0, pilots).Select(i => Pilot.CreateFromName("Pilot " + (char)('A' + i))).ToArray();
                for (int i = 0; i < added.Length; i++)
                    events.AddPilot(added[i], events.Channels[i % events.Channels.Length]);
                test(events, added);
            }
            finally
            {
                Logger.CleanUp();
                IOTools.WorkingDirectory = previous;
            }
        }
    }
}
