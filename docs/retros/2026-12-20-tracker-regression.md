# Retro: the 20 December tracker build tracked worse than the one it replaced

Written 2026-12-20, the evening it happened. Times are local (EST).

## Summary

A new PuckTracker build went onto the phone at 18:08 and tracked the ball badly. The build from 18 December was put back at 18:16 and tracking was "much better", though still poor in low light.

The new build carried every tracker change made since 18 December. None of them had run on a phone before.

**Most likely cause:** once the ball is found, the new detector accepts paler and darker pixels as ball-coloured (saturation 0.28 down to 0.22, brightness 0.16 down to 0.13). In a dim, warm-lit room the floor can fall inside that range. In simulation this one change reproduces the failure and undoing it removes the failure. It has not been confirmed on the phone.

**Possible second cause:** the new build limits the shutter to 1/100 s, which gives the camera 0.6 times the light of the old build and a noisier picture in a dim room. This cannot be tested without the phone.

**Not known:** what the bad build was actually sending. It was replaced before anything was measured, so there are no numbers from it.

The phone still runs the 18 December build. The new tracker is uncommitted in the working tree and should not be installed for play until the steps at the end are done.

## What happened

| When | What |
|---|---|
| 18 Dec, 19:55 to 20:42 | Several builds installed during an evening of play. The last, at 20:42, stayed on the phone for two days. Tracking was good. |
| 19 Dec, 09:36 to 09:42 | Everything since April committed in three commits, ending at `df6dc40`. This includes phone-side touch counting, which was never installed. |
| 19 Dec, from 12:30 | All five phases of [the latency and tracking plan](../plans/latency-and-ball-tracking.md) implemented in the working tree by two agent sessions. Checked with the Mac tests and an unsigned compile. Not committed. |
| 20 Dec, 18:08 | Asked to install the new app. The Claude Code session built the working tree and installed it. |
| 20 Dec, 18:11 | "It's not doing a good job tracking the ball." |
| 20 Dec, 18:16 | A signed build from 18 December (binary dated 20:23), left in `/private/tmp` by the other session, reinstalled and opened. |
| 20 Dec, 19:22 | "That tracking is much better (though still performs poorly in low light)." |

The game was the same working tree the whole evening. Only the phone app changed between bad and good, so the fault is in the phone app.

## What changed in the bad build

Seventeen tracked files under `ios/` changed (+1,806, −724) and three source files were added. The changes that affect what the detector sees or decides:

| # | Change | Where | Verdict |
|---|---|---|---|
| 1 | Looser rules while following the ball: saturation 0.28 → 0.22, brightness 0.16 → 0.13, smallest group 6 → 4 cells, longest-to-shortest side 3.2 → 4.5, fill 0.38 → 0.30. Used on every frame once the ball is found. | `BallTrackingCore.swift`, `following` | **Reproduces the failure in simulation.** The two colour numbers alone are responsible. |
| 2 | Shutter limited to 1/100 s. The camera makes up the light with 1.67 times the gain. It relaxes to 1/60 s only when gain reaches 85% of its maximum, or the picture stays more than 0.7 stops too dark for two seconds. No switch. | `CameraManager.capShutter`, `ShutterPolicy` | Plausible, untested. Needs the phone. |
| 3 | Focus and white balance locked once tracking has been good for 0.6 s. Released when the phone moves, the area is being marked, or the ball is lost for 3 s. On by default. | `SceneLock`, `CameraManager.applySceneHold` | Plausible, untested. Needs the phone. |
| 4 | Camera delivers YCbCr instead of BGRA, and the app converts each pixel itself. | `PixelFrame`, `BallDetector.withPixels` | No harm in simulation. The colour matrix on a real camera frame is unverified. |
| 5 | While following, only a window around the ball is read; pieces of a split ball are joined; the centre is re-measured on every pixel. | `BallTrackingCore.detect`, `joined`, `refined` | Removing the joining or the re-measuring changed nothing in simulation. |
| 6 | A ball back where it vanished within a second is accepted on one frame, not two. | `BallTrackingCore.detect` | Untested. Could re-lock onto a wrong object sooner. |
| 7 | Classifier: lowest usable confidence 0.1 → 0.15; one or two hidden frames (50 ms) keep the side and the touch sequence. | `ClassifierCore.swift` | Unlikely. Affects lanes and touches, not finding the ball. |
| 8 | Detection, classification and sending moved off the main thread; new send queue; the phone's own screen updates about 30 times a second. | `BallDetector`, `OutboundQueue`, `WebSocketManager` | Unlikely, unmeasured. Nothing here changes the picture or what the detector decides. |

Also in the bad build and never on a phone before: the changes committed on the morning of 19 December. The source of the 18 December build was never committed as such, so the detector on the phone cannot be compared line by line with `df6dc40`. The two have the same types except `TouchCounter` and `ClockSyncRequestMessage`.

Both builds were Debug builds. The build type is not a factor.

## Evidence

### From the phone

- The same evening, room and game: new build bad, old build "much better".
- After the old build went back, the relay received 60 frames a second from it. With the ball still, it reported the ball in every frame of a ten-second sample (confidence 0.96). In a later eight-second sample it reported the ball in 82% of frames; nobody was watching what the ball was doing.
- No sample was taken from the bad build.

### From simulation

[`2026-12-20-tracker-regression/compare.sh`](2026-12-20-tracker-regression/compare.sh) runs two versions of the detector on the same simulated frames: a dim ball (hue 58°, saturation 0.62, brightness 0.45) stickhandled at 1.5 Hz across a dim warm floor (hue 38°, brightness 0.32), five seconds a scene. The floor's saturation and the sensor noise vary. The player taps the ball once, as in the app.

Share of frames with the ball reported in the right place:

| Floor saturation | Old, noise 3 / 5 / 7 | New, noise 3 / 5 / 7 | New with change 1's two colour numbers undone |
|---|---|---|---|
| 0.18 | 100 / 100 / 100 | 100 / 99 / 98 | 100 / 100 / 100 |
| 0.20 | 100 / 100 / 99 | 28 / 1 / 2 | 100 / 100 / 100 |
| 0.22 | 100 / 100 / 44 | 1 / 1 / 1 | 100 / 100 / 99 |
| 0.24 | 100 / 15 / 5 | 0 / 1 / 1 | 100 / 99 / 6 |
| 0.26 | 20 / 4 / 1 | 0 / 0 / 0 | 97 / 50 / 1 |

"Old" is the detector as committed in `df6dc40`. "New" is the working tree on 20 December. Noise is the standard deviation of each colour channel on the 0 to 255 scale.

What it shows:

- **The new detector fails where the old one works.** With the floor's saturation between 0.20 and 0.24, the old detector is right in nearly every frame at low noise and the new one in almost none.
- **It fails by following the floor, not by losing the ball.** In nearly all of those frames the new detector reports a place that is not the ball, with a median confidence of 0.76. The game treats 0.5 as solid tracking, so it believes these reports.
- **The colour rule is the cause.** Putting saturation and brightness back to 0.28 and 0.16 in the follow rules, and leaving everything else new, gives the last column. Making all five follow rules strict gives about the old detector's results. Removing the joining or the per-pixel centre changes nothing.
- **The picture layout is not the cause.** The YCbCr path does no worse than BGRA on the same frames.
- **The old detector has little margin in dim light.** At floor saturation 0.22 it goes from 100% right at noise 5 to 97% at 6 and 44% at 7. The shutter limit gives the camera 0.6 times the light; if the noise is mostly photon noise, that is about 1.3 times the noise at the same picture brightness. That step alone could push the old detector over the edge, which is why change 2 is a suspect.

Why the looser rule fails this way: under dim warm light, the floor's hue comes within 24° of the ball's and its saturation sits just under 0.28. The old rule ignores it. The new rule accepts it as soon as the ball has been found, and from then on only looks near the ball, where there is always floor. It never runs out of floor to follow, so it never goes back to the strict rules.

### What the simulation does not show

- It is not the user's room. Whether the real floor falls in the 0.20 to 0.26 band under the real lamps has not been measured. If its hue is more than 24° from the ball's, this failure does not happen.
- The noise is independent from pixel to pixel. A phone camera's noise in low light comes in larger blotches.
- No motion blur, shadows, sticks or skates.
- Nothing about changes 2 and 3, which act on the camera.

## Why it reached the phone

1. **The plan loosened the colour rule without evidence that strictness was the problem.** It listed "strict single-tier thresholds" as a cause of dropouts from reading the code. No recording showed a ball missed for being too pale.
2. **The looser rule replaced the strict one on every followed frame.** It was not a second try after the strict rule found nothing, so it changed ordinary tracking and not only fast cuts.
3. **The tests could not see it.** The synthetic pictures have a plain light-grey floor and no noise. The one dim fixture is a dim ball on that bright floor. The new tests proved that blur and a blade across the ball were handled. None checked that a background just under the old threshold was still ignored.
4. **The checks the plan asked for were skipped.** It asked for a recording before any change and a phone check in "dim lighting, wooden floor background". Its status section records that neither was done. Its "low-light washout" stress case was never added: the only dim fixture predates the plan.
5. **Everything arrived at once.** Five phases, plus the previous morning's commits, in one uncommitted working tree edited by two sessions. There was no way to install one change and compare.
6. **Three camera behaviours were switched on by default with no phone test.** The shutter limit has no switch at all.
7. **The first run on a phone was the family's evening session.** The install report said the build was unverified, but it did not suggest checking it before play or say how to go back.
8. **The bad build was replaced before it was measured.** Ten seconds of listening on the relay would have given numbers to compare.
9. **Going back depended on luck.** The only copy of a working build was in `/private/tmp`, left by another session. No commit matches it.
10. **The documents describe the new tracker as current.** `README.md`, `AGENTS.md` and the plan's status section describe behaviour the phone does not have.

## What went well

- The old build was back five minutes after the report.
- The old phone build works with the new game because the new message fields are optional and the game falls back when they are missing.
- Listening on the relay as one more display gave frame rate and confidence without touching the phone or the game.

## Where things stand

- **Phone:** the 18 December build. With today's game that means touches inside a lane score nothing during a run, Stickhandle counts crossings in the game from lane changes, and the playing-area labels are the older ones.
- **A copy of that build** is in `ios/PuckTracker/build/known-good-2026-12-18/PuckTracker.app`, which git ignores. Its signing profile expires on 25 December at 19:52; after that it has to be re-signed before it can be installed.
- **Working tree:** unchanged. The new tracker is still there, uncommitted.
- **Low light** is a weakness of the old build too, by the user's report and in the simulation.

## What to do next

Nothing below has been done.

1. **Record a baseline from the 18 December build**, in the evening, in the room where the game is played. One minute with `RECORD_TRACKING=1`: ball still for ten seconds, slow sweeps, fast stickhandling. Keep the share of frames with confidence 0.5 or more and the longest gap.
2. **Fix the follow rule, tests first.** Add the simulated scenes to `ios/PuckTracker/Tests/main.swift` so they fail on today's working tree. Then put the follow rule's saturation and brightness back to the finding values, or try the strict rule first and the looser one only when it finds nothing. `compare.sh` shows whether the old results are back.
3. **Put the shutter limit and the focus and white-balance hold behind switches that are off by default.** Test each alone on the phone against the baseline.
4. **One change per install, and a commit before each install**, so every build on the phone matches a commit. Show the commit in the phone's debug bar.
5. **Keep the previous signed build** until the new one has been checked on the phone, and say in the install report how to go back.
6. **Measure before replacing a bad build.** Ten seconds from the relay is enough.
7. **Treat low light as its own piece of work**, starting from a recording made in low light. The old detector's margin there is thin; the shutter policy should favour light over sharpness until a recording shows blur is the larger problem.
8. **Bring `README.md` and `AGENTS.md` in line** with whichever tracker is on the phone once that is settled.
