# Arena UI plan

Decisions made with Sam on 2027-01-01. Where this differs from older notes, this wins.

## Decisions

| Topic | Decision |
|---|---|
| Old desktop window | Stays as a working fallback on Windows, Mac and Linux. Nothing is deleted. The new UI opens by default. |
| Opening the app | The new UI opens in its own window, using installed Chrome or Edge in app mode, otherwise the default browser. |
| Coverage | Every setting and command gets a place in the new UI. Common ones up front, rare ones under Advanced. |
| Video | Lowest delay first. Picture quality drops before delay grows. 8 pilots at once, as one combined picture or as separate feeds. |
| Viewers | Anyone on the venue network can watch video, timing, results and the training leaderboard. |
| Changes | Race control and settings need a sign-in, except on the race PC. Exception: a pilot's pack time and handicap scale can be set by anyone. |
| Battery counter | Training only. Counts packs flown. |
| Handicap | Training only. A scale per pilot, for comparison. |
| Timing | All supported hardware keeps working. RotorHazard gets the smoothest setup and a test checklist. |
| Language | English only for now, built so languages can be added. |
| Original project | Keep merging its updates: engine changes small, additive and in their own files where possible. Do not contact the author. |
| Git | Small commits on one feature branch, pushed to Sam's fork. Never touch master. |

## Rules for training

- **Its own section:** no event, race, length or start button. Timing starts when it is opened and a pilot is on a channel, and goes on until paused. Before this, training meant a fake event with a race that lasted for ever.
- **Channels:** pilots take, swap and leave channels while others fly. Laps stay with whoever flew them.
- **Ranking:** a toggle on the training page, each viewer's own, not a setting: fastest lap, 3 laps in a row, most laps, most packs. The handicap applies to times, not counts. Race ranking keeps the original options.
- **Handicap and packs** show only in training.
- **Packs flown:** starts at 1 with a pilot's first lap of the session. Each gap between laps longer than the pilot's pack time adds one.
- **Pack time:** per pilot, in seconds, kept between events. Default 120 until set.
- **Scale:** per pilot, kept between events, default 1. Adjusted time = real time / scale, so 1.3 turns 26.00 into 20.00.
- **Leaderboard:** the day's training laps. Shows best real lap and adjusted lap, ranked by adjusted, with the adjusted gap to the pilot above and the pilot below.
- The existing start-delay handicap for races is separate and does not change.

## Rules for settings

Sam: "make sure the flow between all the config pages is easy to follow.. it is presently hard to find options".

- One settings area. No settings in separate windows, menus or nested dialogs.
- Groups follow the order an event is set up: event, pilots and channels, timing, video, race rules, sound, screens and streaming, app. The list of groups is always visible.
- Grouped by what people are trying to do, not by which old dialog an option came from.
- Two levels at most: group, then section. Everyday options first, rare ones under Advanced in the same section.
- One search over every option, including its old name. A result opens the option in place and highlights it. Every option has its own link.
- Each option has a plain name and one sentence on what it does.
- State is visible: what is connected, what needs attention, what was changed from the default, and what needs a restart.
- Related options link to each other, such as a channel to its camera and its timer.
- Done when someone who has never seen it finds ten common options without help, and a script proves every old option has a place.

## Always true

- No track map and no positions between gates.
- Nothing on screen without real data behind it.
- Works with no internet.
- The API only grows. Existing endpoints keep their meaning.

## Order of work

1. Video to the browser: one feed, then eight, measured for delay and load.
2. Training: pack time, scale, leaderboard.
3. Instant updates in place of polling.
4. Missing API: timing, video, channels, points, sound, theme, and the remaining commands.
5. Screens for all of it.
6. Serve the UI from the app and open it at start-up, with the old window as a fallback.
7. Open-source clean-up: replace EPPlus, check every package and asset licence.
8. Full race tests, hardware checklist, short user guide.
