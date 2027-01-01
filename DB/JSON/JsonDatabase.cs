using Newtonsoft.Json;
using RaceLib;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Tools;

namespace DB.JSON
{
    public class JsonDatabase : IDisposable
    {
        public int Version
        {
            get
            {
                return 1;
            }
        }

        public DirectoryInfo DataDirectory { get; private set; }
        
        public JsonCollection<Pilot> Pilots { get; private set; }
        public JsonCollection<Patreon> Patreons { get; private set; }
        public JsonCollection<Sponsor> Sponsors { get; private set; }
        public JsonCollection<Club> Clubs { get; private set; }
        public ChannelCollection Channels { get; private set; }


        public EventCollection Events { get; private set; }
        public JsonCollection<Round> Rounds { get; private set; }
        public JsonCollection<Stage> Stages { get; private set; }
        public TrackCollection Tracks { get; private set; }

        public SplitJsonCollection<Race> Races { get; private set; }
        public ResultCollection Results { get; private set; }
        public JsonCollection<FinalResult> FinalResults { get; private set; }

        public Guid EventId { get; private set; }

        public JsonDatabase(DirectoryInfo dataDirectory)
        {
            DataDirectory = dataDirectory;
            Events = new EventCollection(DataDirectory);
            Patreons = new JsonCollection<Patreon>(DataDirectory);
            Sponsors = new JsonCollection<Sponsor>(DataDirectory);
            Clubs = new JsonCollection<Club>(DataDirectory);
            Channels = new ChannelCollection();

            DirectoryInfo trackDir = new DirectoryInfo(IOTools.ResolveFromWorkingDirectory("Tracks"));
            if (!trackDir.Exists)
            {
                trackDir.Create();
            }

            Tracks = new TrackCollection(trackDir);
        }

        public JsonDatabase(DirectoryInfo dataDirectory, Guid eventId)
            :this(dataDirectory)
        {
            Init(eventId);
        }

        public void Init(Guid eventId)
        {
            this.EventId = eventId;
            if (eventId != Guid.Empty)
            {
                DirectoryInfo eventDirectory = new DirectoryInfo(Path.Combine(DataDirectory.FullName, eventId.ToString()));
                Rounds = new JsonCollection<Round>(eventDirectory);
                Stages = new JsonCollection<Stage>(eventDirectory);
                Pilots = new JsonCollection<Pilot>(eventDirectory);

                Races = new SplitJsonCollection<Race>(eventDirectory);
                Results = new ResultCollection(eventDirectory);
                FinalResults = new JsonCollection<FinalResult>(eventDirectory);
            }
        }
        public void Dispose()
        {
        }
    }

    public class JSONDatabaseConverted : JsonDatabase, ICollectionDatabase
    {
        public JSONDatabaseConverted(DirectoryInfo dataDirectory) 
            :base(dataDirectory)
        {
        }

        public virtual IDatabaseCollection<T> GetCollection<T>() where T : RaceLib.BaseObject, new()
        {
            return GetCollection<T>(this);
        }

        // references: where the objects that these refer to are found.
        internal IDatabaseCollection<T> GetCollection<T>(ICollectionDatabase references) where T : RaceLib.BaseObject, new()
        {
            if (typeof(T) == typeof(RaceLib.Patreon))
                return new ConvertedCollection<RaceLib.Patreon, Patreon>(Patreons, null) as IDatabaseCollection<T>;
            
            if (typeof(T) == typeof(RaceLib.Sponsor))
                return new ConvertedCollection<RaceLib.Sponsor, Sponsor>(Sponsors, null) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Event))
                return new ConvertedCollection<RaceLib.Event, Event>(Events, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Club))
                return new ConvertedCollection<RaceLib.Club, Club>(Clubs, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Pilot))
                return new ConvertedCollection<RaceLib.Pilot, Pilot>(Pilots, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Channel))
                return new ConvertedCollection<RaceLib.Channel, Channel>(Channels, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Race))
                return new ConvertedCollection<RaceLib.Race, Race>(Races, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Round))
                return new ConvertedCollection<RaceLib.Round, Round>(Rounds, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Stage))
                return new ConvertedCollection<RaceLib.Stage, Stage>(Stages, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Result))
                return new ConvertedCollection<RaceLib.Result, Result>(Results, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.FinalResult))
                return new ConvertedCollection<RaceLib.FinalResult, FinalResult>(FinalResults, references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Detection))
                return new ConvertedCollection<RaceLib.Detection, Detection>(new DetectionCollection(Races), references) as IDatabaseCollection<T>;

            if (typeof(T) == typeof(RaceLib.Track))
                return new ConvertedCollection<RaceLib.Track, Track>(Tracks, references) as IDatabaseCollection<T>;

            if (typeof(RaceLib.PilotChannel).IsAssignableFrom(typeof(T)))
                return new DummyCollection<T>();

            if (typeof(T) == typeof(RaceLib.Lap))
                return new DummyCollection<T>();

            throw new NotImplementedException();
        }

        public T GetObject<T>(Guid id) where T : RaceLib.BaseObject, new()
        {
            return GetCollection<T>().GetObject(id);
        }

        IEnumerable<RaceLib.SimpleEvent> ICollectionDatabase.GetSimpleEvents()
        {
            foreach (Event even in Events.All())
            {
                yield return even.GetSimpleEvent(this);
            }
        }

        RaceLib.Event ICollectionDatabase.LoadEvent()
        {
            return Events.GetObject(EventId).Convert(this);
        }

        IEnumerable<RaceLib.Race> ICollectionDatabase.LoadRaces()
        {
            return Races.All().Convert(new LoadingDatabase(this));
        }

        IEnumerable<RaceLib.Result> ICollectionDatabase.LoadResults()
        {
            return Results.All().Convert(new LoadingDatabase(this));
        }
    }


    // For loading many objects at once. Those that refer to the same event, race or pilot get the same one,
    // where each would otherwise get a copy built for it.
    public class LoadingDatabase : ICollectionDatabase
    {
        private readonly JSONDatabaseConverted database;
        private readonly Dictionary<Type, object> collections = new Dictionary<Type, object>();

        public int Version { get { return database.Version; } }

        public LoadingDatabase(JSONDatabaseConverted database)
        {
            this.database = database;
        }

        public IDatabaseCollection<T> GetCollection<T>() where T : RaceLib.BaseObject, new()
        {
            if (!collections.TryGetValue(typeof(T), out object collection))
            {
                collection = new LoadingCollection<T>(database.GetCollection<T>(this));
                collections.Add(typeof(T), collection);
            }
            return (IDatabaseCollection<T>)collection;
        }

        public void Init(Guid eventId) { throw new NotSupportedException(); }
        public IEnumerable<RaceLib.SimpleEvent> GetSimpleEvents() { throw new NotSupportedException(); }
        public RaceLib.Event LoadEvent() { throw new NotSupportedException(); }
        public IEnumerable<RaceLib.Race> LoadRaces() { throw new NotSupportedException(); }
        public IEnumerable<RaceLib.Result> LoadResults() { throw new NotSupportedException(); }
        public void Dispose() { }
    }
}
