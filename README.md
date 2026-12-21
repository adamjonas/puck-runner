# Puck Runner

Puck Runner is a local multiplayer setup built from two pieces:

- a browser game in [`game/`](./game)
- an iPhone tracker app in [`ios/PuckTracker/`](./ios/PuckTracker)

The phone tracks ball position from the camera feed, classifies lane/deke/stickhandling input, and streams it over WebSocket to the game. Shared protocol and threshold configuration live in [`shared/`](./shared).

![Puck Runner showing the cyan puck approaching a line of coins between marked obstacles](./game/art/rink-preview.webp)

## Repo Layout

- [`game/`](./game): Vite + TypeScript game client, local relay server, tests
- [`ios/PuckTracker/`](./ios/PuckTracker): SwiftUI tracker app
- [`shared/protocol.ts`](./shared/protocol.ts): shared message types and endpoint constants
- [`shared/tracker-config.json`](./shared/tracker-config.json): shared tracker thresholds and WebSocket config

## Requirements

- Node.js 20+ and npm
- Xcode for the iPhone app
- An iPhone on the same local network as the machine running the game

## Game Setup

Install dependencies:

```bash
cd game
npm install
```

Start the local game and relay server:

```bash
npm run dev
```

The Vite dev server listens on `0.0.0.0:5173`, so other devices on your network can reach it. The relay endpoints are:

- tracker: `ws://<host>:5173/ws/tracker`
- game: `ws://<host>:5173/ws/game`

Other useful commands:

```bash
npm run test:run
npm run build
npm run generate:shared-config
```

## Playing

Choose a skater or play as a guest. Every saved player has a card on the menu. Click the selected skater again to return to Guest, or use the large button beside the skaters to open their page, which shows their bests and starts a run, Penalty Shot or Defender Rush as them. The **+** button opens the roster, where you add and remove players. Each mode's starting screen greets the skater by name with a line of encouragement. Cora, Colby and Caleb have their own lines, any other saved player gets lines written around their name, and all of them live in [`encouragement.ts`](./game/src/encouragement.ts).

### Penalty shot

Select **Penalty Shot** or press **P**. Score at least three goals in five attempts to win. The goalie guards the corner you just scored in and recovers faster on later shots.

![A successful fake draws the goalie left and opens up the right side of the net](./game/art/penalty-preview.webp)

1. **Draw the goalie out** by centering the ball and then moving to one side. You can also press **←** or **→** or tap **Left** or **Right**. The clock starts on your first move.
2. **Cut across** when the goalie leans toward you. If the goalie catches up, try another fake.
3. **Shoot while the target is green.** With the ball there is nothing more to do: the puck fires by itself as soon as your cut beats the goalie. With keys or buttons, press **Space** or tap **Shoot**. If time expires, the puck fires automatically.

Center the ball again before the next attempt. If the tracker loses sight of the ball during the approach, the clock freezes until tracking recovers. On the results screen, press Space to play again or Esc to return to the menu. With the tracker, center the ball, then hold right to replay or left for the menu. Each skater's best penalty score is saved separately from their runner high score.

### Stickhandle

Connect PuckTracker and select **Stickhandle** or press **H**. After the three-second countdown, move the ball into either outside zone. Each trip to the opposite side adds one crossing. Returning to the same side through center adds nothing. Follow the gold arrows for 60 seconds of tracked play.

![A green flash confirms a crossing on the right. A gold arrow points to the next target on the left.](./game/art/stickhandle-preview.webp)

If the ball disappears, the clock freezes. After a second the game pauses until tracking is steady. Reach either side again to start the next crossing. At the end, center the ball, then hold right to replay or left for the menu. Space or Enter replays and Esc leaves the mode. Only completed minutes with a selected skater can set a personal best.

### Defender Rush

Connect PuckTracker before starting **Defender Rush** or pressing **R**. Each of the 12 waves is worth one point. If the defender steals the puck, you still play the next wave. The bar under the instruction shows how long you have to react.

You start with 2.8 seconds to react. Each wave gives you about 0.19 seconds less, and the breaks shrink by 0.03 seconds each time. In the final wave, two defenders close in 0.68 seconds.

![Two defenders close the outside lanes, leaving the green center zone open](./game/art/rush-preview.webp)

- **Waves 1–6** mix dodges and stickhandling. Move out of red into any green zone. On gold, make small back-and-forth movements to [fill the dots](./game/art/rush-protect.webp). You need two reversals on wave 3 and three on wave 6. The last reversal [draws the defender away](./game/art/rush-fake.webp). Hold your zone until the wave ends to score. Leaving early resets your count.
- **Waves 7–12** are all dodges. Two defenders close off your starting zone and one other zone. Move the ball into the single green zone named on screen and stay there until they pass. No reversals are required.

The phone sends the same in-lane reversal count used by Runner. Each qualifying change of direction after the first turn counts once. The clock freezes if tracking drops. If your phone build lacks reversal counts, update PuckTracker or disconnect it and start a keyboard practice round. Use **←** and **→** to move one zone and tap **S** once per simulated reversal. The on-screen buttons work too.

Each skater’s page shows their best number of waves cleared. Press **Space** to replay or **Esc** to leave. With a ball, center it first and hold right to replay or left for the menu.

### Runner

Select **Start Run** or press **Space**. New skaters start with a tutorial.

| Action | Ball | Keyboard |
| --- | --- | --- |
| Switch lanes | Move left or right | ← or → |
| Earn touch points | Reverse direction inside the same lane | S toggles simulated touches without a tracker |
| Replay after a run | Hold right | Space |
| Return to the menu after a run | Hold left | Esc |

In a live run the first reversal in a lane establishes a starting point. Each following reversal within a second and at least 2.5% of the playing width away earns **one point**, regardless of the coin multiplier. The HUD counts your streak until a second passes without a paid touch. Switching lanes resets the reference. This requires a PuckTracker build that sends the touch counter. Older builds still support movement and the separate Stickhandle mode.

The gold segments show progress toward the next score multiplier. Red and white markings show the danger zone around obstacles. About one obstacle in three is a defender from Defender Rush, who holds one lane: switch lanes to get past. Press Esc to leave the tutorial, the tracking check, or a tracking pause.

The game starts silent. The sound button turns on the sound effects and the [music](./game/music/README.md) together, and the choice is remembered until the button is pressed again. The button is on every screen: in the top bar of the menu, at the top right of a skater's page, and in the bottom-left corner everywhere else. Open **Controls and settings** for reduced effects, a reminder of the controls, and **Saved stats**, which clears Cora’s, Colby’s or Caleb’s high score, runs played, best combo and bests for Penalty Shot, Stickhandle and Defender Rush after asking. The game serves its fonts and [artwork](./game/art/) locally.

Photos of faces in the [faces folder](./game/faces/README.md) appear on the defenders, in Defender Rush and in the run, and on the goalie in Penalty Shot, picked at random: a new goalie for each series and new defenders each time they come out. A picture named `goalie` in that folder gives the goalie that one head for good.

## Latency Profiling

The tracker and game include end-to-end software latency instrumentation.

To capture a profiling run:

1. Start the game server with `npm run dev`.
2. Open the game in the browser and start a run.
3. Launch the iPhone tracker app and connect it to the same host.
4. Move the puck/ball for a few seconds.
5. Focus the game browser window and press `Shift+L`.

This downloads a CSV file such as `puck-runner-latency-2026-03-21T15-11-56.000Z.csv` to your browser's default downloads folder.

Click **Tracking** in the lower left during play to expand the timing summary.

- `LAT`: estimated total capture-to-render latency
- `C>D`: camera capture to detection complete
- `D>S`: detection complete to socket send
- `S>R`: phone send to browser receive
- `R>A`: browser receive to input application
- `A>R`: input application to first rendered frame
- `RTT`: browser-to-phone clock-sync round trip

The CSV includes stage timings, translated timestamps, clock-sync RTT and clock offset. When several valid samples arrive between draws, controls process every sample. The profiler measures the newest point at each draw. It keeps the last 10,000 timings. A 120 Hz camera on a 60 Hz display can therefore produce about 60 timing rows per second.

Timing ends when the game submits the scene and updates the overlay. Display processing, scanout and the remaining movement animation can add visible delay. Try the TV's Game Mode when checking responsiveness.

Frames expire 200 ms after capture. Until the browser has a reliable clock estimate it can only account for time spent on the phone. Older trackers without timing data use arrival time. Clock sync starts as soon as a tracker connects and uses the quickest reply from the last 45 seconds. A round trip above 100 ms is too uncertain to use.

To compare tracking between two phone builds, record the same drill with each and summarize the recordings:

```bash
cd game
RECORD_TRACKING=1 npm run dev                        # writes recordings/session-<time>.ndjson
npm run replay:tracking -- recordings/session-A.ndjson recordings/session-B.ndjson
```

The summary gives the frame rate, how often the ball was hidden for a frame or two or lost for longer, lane changes, dekes, touches, and Stickhandle crossings as the phone counted them, as the game would score them, and as lanes alone would give.

## iPhone Tracker Setup

Open [`ios/PuckTracker/PuckTracker.xcodeproj`](./ios/PuckTracker/PuckTracker.xcodeproj) in Xcode.

Before running on a device:

1. Sign in to Xcode with an Apple ID.
2. Select the `PuckTracker` target.
3. In `Signing & Capabilities`, enable automatic signing and choose a development team.
4. If Xcode asks, use a unique bundle identifier for your local build.

In PuckTracker settings, enter the Mac’s Wi-Fi address under **Server IP Address** and tap **Reconnect Now**. The phone and Mac must be able to reach each other on that network.

The XcodeGen configuration optimizes Swift in device test builds so the detector can keep up with the camera. The app requests 720p at 60 frames per second where supported and falls back to 30. Check the actual rate on the Mac. Camera exposure, hardware and the network can affect it.

## Shared Config

The game and tracker share lane boundaries, deke thresholds, WebSocket paths, and message type constants through [`shared/tracker-config.json`](./shared/tracker-config.json).

After editing the config, regenerate the shared constants.

```bash
cd game
npm run generate:shared-config
```

This updates [`SharedTrackerConfig.swift`](./ios/PuckTracker/Sources/SharedTrackerConfig.swift) and the [TypeScript message names](./shared/message-types.ts). `npm run check:shared-config` checks both outputs and also runs as part of `npm run build`. PuckTracker sends positions and clock replies. Displays send clock requests. The relay announces when the first tracker connects or the last one disconnects.

If tracker connections overlap, the newest connection controls the game. Closing it restores the most recent remaining connection. When an active stream changes, the display resets its clock estimate, gesture holds and counter references. Points already earned stay on the scoreboard.

## Notes

- The browser game requires WebGL 2.
- Swift/Xcode module caches are ignored in git via [`.gitignore`](./.gitignore).
- This repo currently has no root Node workspace; run npm commands from [`game/`](./game).

## Tracking setup and troubleshooting

1. Mount the iPhone so the whole playing area is visible and the phone stays still. Use even lighting to limit motion blur. Full frame assumes the camera faces the player. Choose **Playing area** for an angled or side view.
2. Select **Tennis Ball** for a colored ball, or **Dark Puck** for a black puck on a light surface.
3. Tap the actual ball in the preview. This selects its location and learns its hue, including orange/red training balls. **Auto detect** returns to yellow-green ball detection. Color selection lasts until reset, a mode change, or app restart.
4. Wait for **Tracking • Ready**, then tap the scope button to calibrate. The orange target shows the suggested position and the blue dot shows the detected ball. Hold still while the progress bar fills. Invalid lane ordering, movement, or lost tracking prompts a retry.
5. Open **Check tracking** on the Mac. Move the ball to your right and make sure the dot moves right. Then pull the ball toward your feet. In player view, the dot should move toward **YOU**.

The detector now scores connected objects by compactness, size, local contrast (pucks), and continuity with recent motion. Confidence reflects the selected object instead of how much of the whole frame matches its color. Acquisition requires two consistent frames; ambiguous objects require a tap. Short occlusions retain association history, but missing detections always report zero confidence. After a longer loss, the detector searches for a new confirmed object, except that a ball back where it vanished within a second, and the same size, is accepted at once. The normalized-coordinate filter is tuned for quick reversals.

Once a ball is found, each frame reads only the part of the picture the ball can have reached, and accepts a ball there that is smeared, washed out or shaded by motion, or split in two by a stick blade. The winner is then measured again on every pixel, so its position does not move in grid steps.

The camera holds focus and white balance while the ball is followed, so a stick or skater crossing the picture cannot change how the ball looks. It lets go when the phone moves, when the playing area is being marked, or when the ball has been lost for three seconds. It also limits the shutter to 1/100 s while there is light for it, and allows 1/60 s in a dim room. **Settings → Camera** switches the hold off and switches 120 frames a second on. Check the playing area and calibration after changing the frame rate: the camera may show a slightly different picture. The bar at the bottom of the tracker shows the frames a second the camera is delivering and how many frames have been missed.

The game shows the point the phone reported, rejects malformed inputs, and pauses after sustained loss of confident tracking or a silent/disconnected phone. Reconnecting and restoring a visible ball resumes play.

### Tracker regression checks

The camera-independent Swift core can be exercised on a Mac without a phone:

```bash
sh ios/PuckTracker/Tests/run.sh
npm --prefix game run test:penalty-tracker
```

The second command requires the game dependencies. It generates 108 movement patterns in memory and passes the Swift detector and classifier output to the game. The cases cover all four player edges, both directions, bright balls and dark pucks, three cut speeds and 30, 60 and 120 Hz input. Across the five difficulty levels, the goalie should concede 180 well-timed cuts, each released by the cut itself, and stop 360 attempts that hold one side or cut too early, each released by the clock. It uses no camera or recordings.

These synthetic fixtures cover small/dim balls, blur, image edges, separate distractors, ambiguous acquisition, selected colors, large pucks, blank frames, rapid reversals, and reacquisition. They also cover a ball that smears, washes out or passes through shadow while it is followed, a ball split by a stick, a tap on the ball's edge, one- and two-frame blinks, and camera jitter around a turn. They exercise padded pixel rows, portrait 720p frames, and the camera's YCbCr layout in both ranges and both colour matrices against the same BGRA picture. They do **not** establish real-camera accuracy. Device acceptance still needs a session with the actual ball, floor, lighting, camera distance, and fast stickhandling: check crosshair alignment, identity retention, occlusion recovery, and the lost-ball pause.

If regenerating the Xcode project, run `xcodegen generate` from `ios/PuckTracker/`. The project uses the checked-in Info.plist so regeneration preserves camera permission text and landscape orientation.

## Setup checks, playing area, and tracking drill

- Choose **Playing area** on the phone. Tap the four corners of your floor space in any order. Drag a handle to adjust it. Each corner should form a clear bend in the outline.
- Tap the edge nearest your feet. Check **YOU**, **L** and **R** from your stance, then tap **Use area**. Use **Swap L/R** if needed. Detection ignores the background outside the outline. The lane and pull-back guides follow the same perspective as the controls.
- Changing the area keeps the selected color and resets lane calibration. The outline and its calibration last for this app session. Recheck the outline after moving the phone. Rotation can pause input, but sliding the phone may go undetected. Choose **Keep area** if the outline still fits, **Edit area** to adjust it, or **Use full frame** to clear it.
- On older phone builds the Mac assumes that the camera faces the player. The **Swap L/R** button under **Check tracking** changes that setting in this browser. Updated phones send player coordinates directly and control orientation from **Playing area**.
- Hold left, center and right in the drill, then make four quick reversals. Blue means the ball can hit a target. Amber shows a weak or paused camera detection. Signal availability measures time with fresh, confident readings after first detection and excludes setup pauses. Judge accuracy by whether the dot follows your ball.
- The readout under the drill shows updates per second and the estimated average time from camera capture to browser rendering after clock sync. Display hardware and movement animation add further delay. Ball-controlled lane changes and full penalty cuts take 80 ms. Keyboard timing and the 200 ms collision grace window stay the same.
- After tracking loss, play and tutorials freeze. Recovery requires 0.6 seconds of stable, fresh input and a visible two-second countdown. Another loss cancels recovery. Gameplay timers are preserved during the pause.
- **Reduced effects** under **Controls and settings** limits rendering resolution and turns off camera movements, trails, ice spray, coin spin, and decorative animations. Rink movement, countdown numbers, hit messages, and hold progress remain visible. The game saves your choice locally and defaults to the browser's reduced-motion preference.

Validation still needs a live device session for camera placement, motion-blur thresholds, real lighting, and subjective control feel. Synthetic tests cannot substitute for that check.
