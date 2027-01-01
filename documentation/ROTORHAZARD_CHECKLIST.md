# RotorHazard checklist

Do this at home before a race day. It takes about 20 minutes. So far FPVTrackside has been tried only against a program that imitates RotorHazard 4.5 with its FPVTrackSide Connector 1.2.1, not against a real timer.

## Set up RotorHazard

- [ ] RotorHazard is version 4.5.1 or newer. The current plugin needs it.
- [ ] The **FPVTrackSide Connector** plugin is installed: in RotorHazard, open the community plugins and install it, then restart RotorHazard. Nothing works without it.
- [ ] The timer and this PC are on the same network. A cable is better than Wi-Fi.
- [ ] You can open RotorHazard's own page from this PC. Note its address. The port is usually 5000.

## Connect

- [ ] In Settings > Timing > Timers, add **RotorHazard 4.0+** with that address and port.
- [ ] Press **Test**. It should say it connected. If not, it says what is wrong.
- [ ] The event has no more channels than the timer has receivers.

## Race

- [ ] Make a race with two pilots and press **Start race**. RotorHazard's own page should show the race running, with the same names.
- [ ] Wave or fly each quad through the gate. Each pass appears on Live in well under a second, for the right pilot.
- [ ] Compare three lap times with RotorHazard's page. They should be the same to the thousandth, or the last digit.
- [ ] Stop the race. RotorHazard stops too.
- [ ] Stop and **resume** a race. The clock carries on from where it stopped.
- [ ] Start a race and call it off during the countdown. The next race still starts.

## Lose the connection on purpose

- [ ] During a race, unplug the timer's network for five seconds and plug it back in. Timing should come back within a few seconds of the network. Passes made while it was away are lost.
- [ ] Turn the timer off and press Start. The arena should say the timer isn't connected.

## Training

- [ ] For long sessions, turn on **Ask the RotorHazard for less** under Settings > Timing > Timers (it is an advanced option). RotorHazard then doesn't save every race, which keeps a small computer quick. It also turns off marshalling and adaptive calibration, so turn it off again for racing if you use those.
- [ ] Go to training with one pilot on a channel. Timing starts by itself.
- [ ] Put a second pilot on another channel while the first flies. Both get laps.
- [ ] Leave it running for an hour. Laps still appear as quickly as at the start.

## With video

- [ ] All cameras you will use are connected, each showing the right pilot.
- [ ] Race with every camera on. The video stays smooth and laps still appear at once.

If a step fails, note which one, the time, and what the arena said. The `log` folder next to FPVTrackside has the details for that time.
