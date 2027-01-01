using RaceLib;
using System;
using System.Linq;
using Tools;

namespace UI
{
    public static class EventStore
    {
        public static void Add(Event eve, Profile profile)
        {
            using (IDatabase db = DatabaseFactory.Open(Guid.Empty))
            {
                if (eve.Channels == null || !eve.Channels.Any())
                    eve.Channels = Channel.Read(profile);
                db.Insert(eve);
            }
        }
    }
}
