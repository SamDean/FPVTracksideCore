# Arena guide

The arena is FPVTrackside's browser interface. It opens by itself when FPVTrackside starts. The original window is still there and does everything it always did.

You need Windows 10 or 11, or Linux, or a Mac with macOS 15 or newer. A graphics card helps but isn't required. On Linux, install FFmpeg 7 (Ubuntu 25.04, Debian 13, or newer have it) for recordings, replays and video in the browser, and `espeak-ng` for speech.

## Your first race

1. **Event** (top left): make an event, or open one you have.
2. **Settings > Pilots and channels > Channels**: choose the event's channels.
3. **Settings > Timing > Timers**: add your timer and press **Test**. To try things out without one, add the simulated timer.
4. **Settings > Video > Cameras**: add what is plugged in, say how many pilots are in the picture, and click each part to choose its channel. The top of the page then shows whether every channel has a picture.
5. **Pilots**: add everyone. You can paste a list of names.
6. **Rounds**: press **Make the first round** and everyone is put in a race.
7. **Live**: press **Start race**.

Can't find a setting? Type what you want to change in the search box at the top of Settings.

## Rounds and brackets

Everything about a round is on the **Rounds** page. Choose the round, then:

- **Next round**: mix the pilots up, fly the same races again, put the best pilots together or spread them out, or make the final. You can send only the top 4, 8 or 16 through, or tick names.
- **Start a bracket or format**: double elimination, chase the ace and others, built in or from a script or spreadsheet. Those make their next round by themselves as results come in. Pilots who finish level, such as those who all crashed at the start, are split by their best laps of the day.
- **Totals**: points, best laps, race time or laps over the rounds.
- A race's line-up, channels and result can be changed by hand. Saving laps afterwards works the result out again.

## When the timer got it wrong

Press **Fix laps** on Live or Results. Take out a crossing that wasn't one, add one that was missed, or split a lap in two. Likely mistakes are marked. You see what it does to the result, and nothing changes until you save.

To set how strong a signal counts as a pass, see **Signal now** in **Settings > Timing > Timers**. It shows live how well each channel is heard, with the steps to follow.

## Recordings

Turn on **Record this camera for replays** for each camera in Settings > Video > Cameras.

- A race that was stopped and resumed, or whose camera dropped out, has its recording in parts. The replay goes from one to the next.
- The recordings of the last 50 races are kept, or as many as you set, and fewer when the disk is filling up. Eight cameras take about 12 MB a second.
- A race doesn't start when there is too little room to record it.

## Taking the results away

On **Results**:

- **Download** saves the results of every race, every lap or the best laps as a file for Excel, Google Sheets or LibreOffice.
- **YouTube chapters** makes the list of times to paste under a video of the event, so each race gets its own chapter. Say where the first race starts in the video.

## Training

Training needs no event, race or start button. Press **Training**, then **Go to training**.

- Timing starts by itself once the timer is connected and someone is on a channel. It goes on until you press **Pause training**.
- To put a pilot on a channel, click the channel and then the pilot. You can do that while others fly. Laps stay with whoever flew them.
- Rank by **Fastest lap**, **3 laps** in a row, **Laps** or **Packs**. Each screen has its own choice.
- **Handicap scale**: a pilot's times are divided by it. At 1.3, a lap of 26.00 counts as 20.00. It doesn't change lap or pack counts.
- **Packs flown**: a gap between laps longer than the pilot's pack time counts as a new pack.
- Cameras and timers can't be changed while training is timing. Pause first.

### Let pilots register themselves

Turn on **Pilots register themselves** on the Training page and show them the code to scan. Without signing in they can add themselves, enter their details and picture, and take a free channel. They can't take a channel someone else is on.

It works on trust: anyone at the venue can also change another pilot's details. It stays on until you turn it off.

Someone who joined in training can be added to a race event later by name, with their details and picture.

## Phones and other screens

Out of the box, only this PC can open the arena. To let others in, press **Share** and turn it on. Windows asks for permission the first time.

- Anyone on the same network can then watch the video, times and results.
- Is the Wi-Fi struggling? Each device takes about 2 Mbit/s for every camera. **Who can watch live video**, on the same page, limits that to people who are signed in or to this computer. Times and results stay open to everyone.
- Running races and changing settings needs a sign-in. Add people under **Settings > App > Helpers**.
- For a big screen, open the page you want on it. The training page remembers its ranking in the address, so you can bookmark it.

Use a network you trust. The pages aren't encrypted.

## When something is wrong

| You see | Try |
|---|---|
| A race won't start | The reason is shown where you pressed Start |
| Waiting: no timer is set up | Settings > Timing > Timers |
| Waiting: the timer isn't connected | Check its power and network, then press **Test** in Settings > Timing > Timers |
| "The timer isn't connected" during a race | Laps are being missed. It starts timing again by itself when the timer is back; add the missed laps with **Fix laps** |
| "Race … was interrupted" | The PC lost power or FPVTrackside closed during that race. Carry on, end it where it was cut off, or fly it again. The laps until then are kept |
| A camera isn't connected | Close other programs that use it, such as OBS, then look again |
| Choppy video with many cameras | Choose a smaller resolution for each camera: 480p is plenty for a small screen |
| The arena didn't open | Go to `http://localhost:8080/arena/` in Chrome or Edge |

## See also

- [RotorHazard checklist](ROTORHAZARD_CHECKLIST.md)
- [REST API](REST_API.md)
- [FPVTrackside Manual](FPVTrackside%20Manual.md), for the original window
