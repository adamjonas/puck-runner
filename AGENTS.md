# Puck Runner

Hockey games controlled by a physical tennis ball or puck tracked by an iPhone camera. The game renders in a browser and is shown on a TV.

This file is the guide for coding agents working in this repo. `CLAUDE.md` only imports it.

## Architecture

```
iPhone (PuckTracker) ──WS──▶ Vite dev server (WS relay) ──▶ Browser (game)
                              ws://[host]:5173/ws/tracker      ws://[host]:5173/ws/game
```

One Vite process serves the game and relays WebSocket messages between the iPhone tracker and browser displays. The newest connected tracker handles both input and clock sync. Displays receive first-connect and last-disconnect notifications. A `tracker_changed` message resets clock and gesture references when one stream replaces another.

## Project Structure

- `shared/` — Protocol types and `tracker-config.json`, the single source of truth for lane boundaries, deke thresholds, WebSocket paths and message names
- `game/` — Vite + TypeScript browser game (Three.js WebGL renderer, HTML/CSS overlays)
- `game/server/ws-plugin.ts` — The WebSocket relay, as a Vite plugin
- `game/server/cable-link.ts` — Moves the phone from Wi-Fi to the USB cable when the cable is ready
- `ios/PuckTracker/` — Swift/SwiftUI iPhone tracker app
- `docs/plans/` — Feature specs
- `docs/retros/` — What went wrong, why, and what to do about it

## Game Modes

All five start from the title screen. It shows every saved player, three to a row, and scales the menu down so extra rows stay on screen. Selecting a skater there also shows a large button to that skater's page, beside the skaters.

| Mode | Start | State | What it is |
|---|---|---|---|
| Run | Space / Enter | screens `countdown`, `playing` | Endless runner: switch lanes, collect coins, dodge obstacles. About one obstacle in three is a Defender Rush defender holding a lane (obstacle type `defender`) |
| Penalty Shot | `P` | `state.penalty` (`PenaltySeries`), screen `penalty` | Five approaches from center ice. With the ball, cuts set up the shot and the clock releases it at zero. Keyboard and touch practice also allow an early shot. |
| Colby vs Cora | `V` | `state.penalty.duel` (`PenaltyDuel`), screen `penalty` | Colby shoots first. After each verdict the skaters swap roles. Five shots each, then paired sudden death. Both shots in a round use the same difficulty. A tracked turn starts after a 500 ms center hold and a move to either side. Solo stats stay separate. |
| Stickhandle | `H`, tracker only | `state.stickhandle` (`StickhandleRun`), screen `stickhandle` | 60 seconds counting left/right zone crossings |
| Defender Rush | `R` | `state.rush` (`DefenderRush`), screen `rush` | Fifteen waves using the phone's `lane` only. Waves 2, 4 and 6 each require an out-and-back between two gold zones. All others require a green zone at contact. In-zone touches were unreliable, so keep them out of this mode unless requested. |

During a run, each stickhandling touch inside the current lane pays 1 flat point. Touches are counted on the phone and sent as a running total (`stickhandling.touches`). Stickhandle crossings are counted on the phone the same way (`stickhandling.zoneCrossings`); the game counts from lanes only for a phone build that does not send it.

Music (`game/src/music.ts`) plays the family's own song files from `game/music/` in one rotation across the menus, player pages and every mode. The game is silent until the sound button turns sound on; that one choice covers sound effects and music and is saved in localStorage. Every screen has a copy of the button (`game/src/sound-button.ts`). There is no spoken commentary. That folder is git-ignored except its README; never add recordings to the repo.

Faces: square photos in `game/faces/` (`game/src/face-library.ts`) go on the defenders, in Defender Rush and in the run, and on the Penalty Shot goalie, whose helmets then lose their visor or cage (`game/src/face-plate.ts`). `FaceDeck` hands them out at random, a new goalie each series and new defenders each wave or each time one comes out in a run, with everyone seen once before anyone repeats. A picture named `goalie` in that folder is different: it is a whole head, mask and all, cut out on a clear square, and the goalie wears it in every series in place of a random face. With the folder empty, and in tests, the players keep their cages. The folder is git-ignored except its README; never add the family's photos to the repo.

Player pages (`game/src/player-page.ts`) show a skater's bests and stats. Cora, Colby and Caleb are the builtin skaters (`BUILTIN_PROFILES` in `game/src/profiles.ts`), each with a number, a photo in `game/public/avatars/` and a page of their own; other players get the default. A page's own picture (Cora's cutout, Colby's cutout in goalie gear, Caleb with the chicken) is in `game/public/players/`. Every page has buttons to start a run, Penalty Shot and Defender Rush as that skater. The end screen of every game shows the page's picture again, on the skater's own hockey card in the page's colours (`game/src/star-card.ts`, gold for a win or a new best); a guest or a player with no picture gets no card. Each mode's starting screen shows the skater a line from `game/src/encouragement.ts`: the builtin skaters' own lines, lines built around the name for any other saved player, nothing for a guest.

Colby vs Cora always uses the two built-in player cutouts. `game/src/duel-art.ts` defines the helmet area of each for the goalie. The duel skips the random faces and the solo `goalie` override.

## Development

```bash
cd game && npm run dev              # Vite + WS relay on :5173
npm run play                        # Build, then serve the finished copy with the same relay on :5173
npm run test:run                    # Vitest, once
npm run build                       # Checks generated config, type-checks, builds
npm run generate:shared-config      # Regenerate after editing shared/tracker-config.json
sh ../ios/PuckTracker/Tests/run.sh  # Phone-side tests on the Mac, no device needed
RECORD_TRACKING=1 npm run dev       # Also write every tracker frame to game/recordings/
npm run replay:tracking -- recordings/<file>.ndjson   # Lane, touch and crossing counts of a recording
```

Without an iPhone: arrow keys switch lanes, `S` simulates stickhandling, Space or Enter starts.

### Generated files — do not edit by hand

`game/scripts/generate-shared-config.mjs` reads `shared/tracker-config.json` and writes:

- `shared/message-types.ts`
- `ios/PuckTracker/Sources/SharedTrackerConfig.swift`

`npm run build` fails if either is stale.

## iOS

Requires Xcode. Open `ios/PuckTracker/PuckTracker.xcodeproj`, set your team, build to a device. After adding or removing Swift files: `cd ios/PuckTracker && xcodegen generate`.

Command-line builds need full Xcode selected. If `xcode-select -p` points at the Command Line Tools, prefix commands with `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`. `DEVELOPMENT_TEAM` is empty in the project, so pass it to `xcodebuild` on the command line.

When the protocol or touch counting changes, rebuild and reinstall the phone app along with the game.

Since 20 December 2026 the phone runs the 18 December build, not the working tree's tracker, which tracked worse when it was tried. Read `docs/retros/2026-12-20-tracker-regression.md` before installing a tracker change.

Restarting the game server can leave that phone build disconnected for minutes: seven on 28 December 2026, after the port was closed for two seconds. Its reconnect appears to wait for a network change (`waitsForConnectivity` in `WebSocketManager`). Tapping Reconnect Now in the app's settings brings it back at once. Avoid restarting the server on :5173 while someone is playing. `npm run build` alone refreshes what `npm run play` serves.

Tracking logic lives in files with no UIKit, AVFoundation or Combine, which `Tests/run.sh` compiles on the Mac: `BallTrackingCore`, `ClassifierCore`, `TouchCounter`, `OutboundQueue`, `TrackingQuality`, `PlayingSurface`. Put new logic there, with tests in `Tests/main.swift`. `BallDetector`, `PositionClassifier`, `WebSocketManager` and `CameraManager` only connect those to the camera, the screen and the socket.

A frame goes from camera to socket without touching the main thread: `BallDetector` detects and classifies on its own queue and `WebSocketManager` sends from its own. The screen gets a copy of the latest result about thirty times a second. Keep it that way: nothing on that path may wait for `DispatchQueue.main`.

## Key Decisions

- TypeScript + Vite + Vitest for the game; tests are written first
- WS relay as a Vite plugin (one process)
- The USB cable is the default link and Wi-Fi the fallback. The phone connects to the Mac's `.local` name, because the cable address changes with every plug-in. It chooses a link only when it connects, so the relay drops a phone on Wi-Fi once the cable has held, at most twice per plug-in
- Central `GameState` class holds all mutable state
- Game logic runs in rink units and milliseconds, never screen pixels
- Input pipeline: 60fps capture (120 as a phone setting) → detection, 1-Euro filter and classification (iOS) → confidence gating (game). The game shows the point the phone reported and never predicts one
- Confidence thresholds for both sides are in `shared/tracker-config.json` (`confidence.classify`, `control`, `solid`)
- A ball hidden for one or two frames (at most 50 ms) keeps its side, its touch sequence and its crossing reference, on the phone and in the game; a phone setup pause loses them at once
- While a send is in flight the phone keeps the newest sample, plus any lane change or deke edge before it (`OutboundQueue`); totals only grow, so a replaced sample loses no points
- Lanes, stickhandling and in-lane touches are classified on the phone; the game trusts the phone's `lane`
- No mode uses a pull back: the playing area has no room for one. The phone still classifies it and sends `deke`, and the game ignores that field
- Ball lost: 1s grace period, then pause with an overlay; modes with a clock freeze it immediately. In a run nothing can hit the skater while the ball is unseen (`state.ballUnseen`)
- Lane transition: 200ms invincibility
- HSV color detection with a marked playing area (iOS `BallTrackingCore`, `PlayingSurface`)
- Auto-reconnect with exponential backoff on WS disconnect, both sides
- Object pooling for obstacles and coins
- Apply fresh samples immediately. The 200 ms limit includes both phone processing and synchronized network transit.
- Profiles and bests live in the browser's localStorage. Data the game cannot read is copied to `puck-runner-profiles-damaged` before anything is dropped
- The run has no combos; they were removed on 28 December 2026 because nobody watched them. It scores coins with their multiplier, in-lane touches and a point per second. Saved players still get an empty `bestCombo`, which a copy of the game from before that date needs to read them
- A run's new best is measured against the skater's own best (`state.personalBest`). `state.highScore` is the top of the board across saved players. A guest has neither
- On every result screen the ball rests at center before a hold chooses replay or menu, and a lost ball has to come back through center
- A gap between frames longer than 200 ms, such as a hidden tab, is left out of a run's clock
- iOS: free dev account (re-sign weekly)
