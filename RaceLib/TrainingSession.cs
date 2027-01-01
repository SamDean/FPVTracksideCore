using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Tools;

namespace RaceLib
{
    // Training without a race to set up: an event of its own that times from the moment it is open until
    // it is paused. Underneath is one never-ending race, so every timer works as it does for racing.
    public class TrainingSession
    {
        public static readonly Guid EventId = new Guid("7a7a1e1e-0000-4000-8000-747261696e21");

        private static readonly TimeSpan retry = TimeSpan.FromSeconds(3);

        private readonly EventManager eventManager;
        private volatile bool starting;
        private DateTime nextTry;

        private RaceManager Races { get { return eventManager.RaceManager; } }

        public bool Active { get { return eventManager.EventId == EventId; } }
        public bool Timing { get { return Active && Races.RaceRunning; } }
        public bool Paused { get; private set; }

        // Why it isn't timing yet. Null when it is, or is paused.
        public string Problem { get; private set; }

        public TrainingSession(EventManager eventManager)
        {
            this.eventManager = eventManager;
        }

        // Makes the training event the first time. Pilots come along from the event that is open.
        public static void Prepare(Event from, Action<Event> add)
        {
            if (!Exists())
            {
                add(new Event
                {
                    ID = EventId,
                    Name = "Training",
                    EventType = EventTypes.Training,
                    RaceLength = TimeSpan.Zero,
                    Laps = 1000,
                    MinStartDelay = TimeSpan.Zero,
                    MaxStartDelay = TimeSpan.Zero,
                    RaceStartIgnoreDetections = TimeSpan.Zero,
                    MinLapTime = from?.MinLapTime ?? new Event().MinLapTime,
                    Channels = from?.Channels ?? new Channel[0],
                    Ranked = false,
                    VisibleOnline = false,
                });
            }
            if (from == null || from.ID == EventId)
                return;

            using (IDatabase db = DatabaseFactory.Open(EventId))
            {
                Event training = db.LoadEvent();
                HashSet<Guid> there = training.Pilots.Concat(training.RemovedPilots).Select(p => p.ID).ToHashSet();
                PilotChannel[] missing = from.PilotChannels.Where(pc => pc.Pilot != null && !pc.Pilot.PracticePilot && !there.Contains(pc.Pilot.ID)).Select(pc => pc.Clone()).ToArray();
                if (missing.Length == 0)
                    return;
                training.PilotChannels.AddRange(missing);
                db.Upsert(missing.Select(pc => pc.Pilot));
                db.Upsert<PilotChannel>(missing);
                db.Update(training);
            }
        }

        private static bool Exists()
        {
            using (IDatabase db = DatabaseFactory.Open(Guid.Empty))
                return db.GetSimpleEvents().Any(e => e.ID == EventId);
        }

        // Everyone who trains. Each event keeps its own pilots, so others look here for people who joined in training.
        public static Pilot[] KnownPilots()
        {
            if (!Exists())
                return new Pilot[0];
            using (IDatabase db = DatabaseFactory.Open(EventId))
                return db.LoadEvent().Pilots.ToArray();
        }

        // Every frame, on the UI thread. Keeps trying, because timers can take a while to connect.
        public void Update()
        {
            if (!Active || Paused || starting || Races.PreRaceStartDelay || DateTime.Now < nextTry)
                return;
            if (Races.RaceRunning)
            {
                Problem = Races.TimingSystemManager.Connected ? null : "The timer isn't connected";
                return;
            }
            nextTry = DateTime.Now + retry;
            if (!Races.TimingSystemManager.Connected)
            {
                Problem = Races.TimingSystemManager.TimingSystemCount == 0 ? "No timer is set up" : "The timer isn't connected";
                return;
            }

            NewRace();
            // A race can't start empty.
            if (!Races.HasPilots)
            {
                Problem = "Choose who is flying";
                return;
            }
            starting = true;
            Task.Run(() =>
            {
                try
                {
                    bool started = Races.PreRaceStart() && Races.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero);
                    if (!started)
                        Races.CancelRaceStart(true);
                    Problem = started ? null : "The timer didn't start";
                }
                catch (Exception e)
                {
                    Logger.RaceLog.LogException(this, e);
                    Problem = e.Message;
                }
                finally
                {
                    starting = false;
                }
            });
        }

        // One that hasn't started, with everyone on the channel they were on.
        private void NewRace()
        {
            Race current = Races.CurrentRace;
            if (current != null && !current.Started)
                return;
            Race last = current ?? Races.Races.Where(r => r.Type == EventTypes.Training).OrderBy(r => r.Creation).LastOrDefault();

            Round round = eventManager.RoundManager.GetCreateRound(1, EventTypes.Training);
            Race race = new Race(eventManager.Event) { Round = round, RaceNumber = Races.GetRaceCount(round) + 1 };
            Races.AddRace(race);
            using (IDatabase db = DatabaseFactory.Open(eventManager.EventId))
            {
                foreach (PilotChannel seat in last?.PilotChannelsSafe ?? new PilotChannel[0])
                {
                    if (seat.Pilot != null && eventManager.Event.Pilots.Contains(seat.Pilot) && eventManager.Channels.Contains(seat.Channel))
                        race.SetPilot(db, seat.Channel, seat.Pilot);
                }
            }
            Races.SetRace(race);
        }

        public void Pause()
        {
            Paused = true;
            Problem = null;
            if (Races.PreRaceStartDelay)
                Races.CancelRaceStart(false);
            Races.EndRace();
        }

        public void Resume()
        {
            Paused = false;
            nextTry = DateTime.MinValue;
        }

        // Who flies on a channel from now on. Laps stay with whoever flew them. Null frees the channel.
        // With onlyIfFree nobody is pushed off: it changes nothing and returns the other pilot who is on the
        // channel, or on one too close to it to fly at the same time. Otherwise returns null.
        public Pilot Seat(Channel channel, Pilot pilot, bool onlyIfFree = false)
        {
            if (Races.CurrentRace == null || Races.CurrentRace.Ended)
                NewRace();
            PilotChannel taken = Races.CurrentRace.PilotChannelsSafe.FirstOrDefault(pc => pc.Pilot != null && pc.Pilot != pilot && pc.Channel.InterferesWith(channel));
            if (onlyIfFree && pilot != null && taken != null)
                return taken.Pilot;

            Pilot[] leaving = Races.CurrentRace.PilotChannelsSafe.Where(pc => pc.Pilot != null && (pc.Pilot == pilot || (onlyIfFree ? pc.Channel == channel : pc.Channel.InterferesWith(channel)))).Select(pc => pc.Pilot).ToArray();
            foreach (Pilot other in leaving)
                Races.RemovePilotFromCurrentRace(other, false);
            if (pilot != null)
                Races.AddPilot(channel, pilot);
            Races.PilotsChanged();
            nextTry = DateTime.MinValue;
            return null;
        }
    }
}
