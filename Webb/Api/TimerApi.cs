using RaceLib;
using System;
using System.Collections.Generic;
using System.Linq;
using Timing;

namespace Webb.Api
{
    // /api/v1/timer: whether the timers are there, and how well they hear each channel.
    public partial class RestApi
    {
        private void RegisterTimer()
        {
            Get("timer", "Race control", "The timers, and how well they hear each channel", typeof(TimerDto), TimerState,
                "With `?signal=true`, which needs the Operator role, also the signal strength per channel, from timers that measure it. They listen on the channels of the last race that was started. Poll it while a pilot holds their quad at the gate to set the timer's sensitivity.", query: new[] { "signal" });
            Write("POST", "pilots/spread-channels", "Pilots", "Share the channels out evenly over the pilots", null, typeof(PilotDto), SpreadChannels,
                "By name, and each stays on their kind of video. Races that are already made keep the channels they have.", responseArray: true);
        }

        private TimingSystemManager Timers { get { return RaceManager.TimingSystemManager; } }

        private object TimerState(ApiRequest r)
        {
            // Some timers have to do extra work for it.
            bool signal = r.Query["signal"] == "true";
            if (signal)
                ApiAuth.Require(r.Context, ApiRole.Operator);
            return new TimerDto
            {
                Connected = Timers.Connected,
                Timers = Timers.AllSystems.Select(t => new TimerStatusDto
                {
                    Name = t.Type.ToString(),
                    Connected = t.Connected,
                    Role = Timers.PrimeSystems.Contains(t) ? "lap" : Timers.SplitSystems.Contains(t) ? "split" : "control",
                    Notes = t.Status.Select(s => new TimerNoteDto { Ok = s.StatusOK, Text = s.Value }).ToList(),
                }).ToList(),
                Signal = signal ? // Receivers without a pilot can be left on a channel another one is on.
                Timers.GetRSSI().Where(s => s.ScaleMax > s.ScaleMin).GroupBy(s => s.Frequency).OrderBy(g => g.Key).Select(g => new TimerSignalDto
                {
                    Frequency = g.Key,
                    Channel = eventManager.Channels.Where(c => c.Frequency == g.Key).Select(c => ToDto(c).Label).FirstOrDefault(),
                    Strength = Math.Round(g.Max(s => Math.Clamp((s.CurrentRSSI - s.ScaleMin) / (s.ScaleMax - s.ScaleMin), 0, 1)), 3),
                    Passing = g.Any(s => s.Detected),
                }).ToList() : null,
            };
        }

        private object SpreadChannels(ApiRequest r)
        {
            eventManager.RedistrubuteChannels();
            Log("channels shared out");
            return eventManager.Event.Pilots.OrderBy(p => p.Name).Select(ToDto).ToList();
        }
    }

    [Doc("The timers.")]
    public class TimerDto
    {
        [Doc("All of them are connected.")] public bool Connected { get; set; }
        [Doc("Each timer that is set up.")] public List<TimerStatusDto> Timers { get; set; }
        [Doc("With `?signal=true`: signal per channel. Empty when no timer measures it.")] public List<TimerSignalDto> Signal { get; set; }
    }

    [Doc("A timer.")]
    public class TimerStatusDto
    {
        [Doc("Name.")] public string Name { get; set; }
        [Doc("Whether it answers.")] public bool Connected { get; set; }
        [Doc("lap = ends laps, split = a gate on the way, control = starts and stops races.", Values = new[] { "lap", "split", "control" })] public string Role { get; set; }
        [Doc("What it says about itself, such as its battery.")] public List<TimerNoteDto> Notes { get; set; }
    }

    [Doc("Something a timer says about itself.")]
    public class TimerNoteDto
    {
        [Doc("False when it needs attention.")] public bool Ok { get; set; }
        [Doc("Text.", Example = "12.1v")] public string Text { get; set; }
    }

    [Doc("How strongly a timer hears a channel.")]
    public class TimerSignalDto
    {
        [Doc("Frequency in MHz.")] public int Frequency { get; set; }
        [Doc("The event's channel on it, if any.", Example = "R1")] public string Channel { get; set; }
        [Doc("0 to 1 of what the timer can show.")] public double Strength { get; set; }
        [Doc("A quad is passing now, from timers that say so.")] public bool Passing { get; set; }
    }
}
