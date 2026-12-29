# Puck Runner artwork

Preview [Runner](./rink-preview.webp), [Penalty Shot](./penalty-preview.webp), [Stickhandle](./stickhandle-preview.webp) or [Defender Rush](./rush-preview.webp). These 1440 × 900 stills show the game rendered with simulated input and stay out of the production bundle.

## Illustrations

The built-in ImageGen tool generated the six original illustrations. Each prompt file includes the full prompt and the WebP export settings. The game serves these files locally.

| Illustration | Game asset | Generation prompt |
| --- | --- | --- |
| Menu skater | [breakaway.webp](../public/art/breakaway.webp) | [Breakaway](./breakaway.txt) |
| Arena crowd | [stands.webp](../public/art/stands.webp) | [Stands](./stands.txt) |
| Results puck | [final-whistle.webp](../public/art/final-whistle.webp) | [Final whistle](./final-whistle.txt) |
| Penalty shot results | [last-line.webp](../public/art/last-line.webp) | [Last line](./last-line.txt) |
| Stickhandle | [edgework.webp](../public/art/edgework.webp) | [Edgework](./edgework.txt) |
| Defender Rush | [rush.webp](../public/art/rush.webp) | [Defenders](./rush.txt) |

## Graphics and motion

The [wordmark](../src/wordmark.svg), [favicon](../public/favicon.svg) and [interface icons](../src/icons.ts) are original vector graphics. The [tracker mark](../../ios/PuckTracker/Assets.xcassets/TrackerMark.imageset/TrackerMark.svg) and [iPhone icon](../../ios/PuckTracker/Assets.xcassets/AppIcon.appiconset/Tracker-1024.png) use the same puck design. The [previous app icon](../../ios/PuckTracker/Artwork/OriginalAppIcon.png) is preserved outside the asset catalog.

Hover over a mode or use Tab to see its illustration. The menu animates the lettering, puck, lights and ice chips separately. Three.js draws the [arena](../src/rink-view.ts), [puck](../src/avatar-view.ts), [trails](../src/puck-trail.ts) and [particles](../src/particle-effects.ts) in real time. The resurfacer and cracked ice use the existing [3D models](../public/models/). **Reduced effects** in the game settings disables decorative animation and camera movement while keeping the playfield in motion.

The [penalty rink](../src/penalty-rink.ts) features an articulated [goalie](../src/penalty-goalie.ts) and a [goal](../src/hockey-goal.ts) built from 3D geometry. The [camera](../src/penalty-motion.ts) follows the puck from [center ice](./penalty-center.webp) to the [shooting position](./penalty-preview.webp) on the shot clock, then glides to a stop. The shooting guide, [flight trail](../src/shot-trail.ts), save and net deformation follow the same [shot simulation](../src/penalty-series.ts).

The [Stickhandle targets](../src/stickhandle-rink.ts) use the lane boundaries from the tracker. Quick turns leave a short [streak](../src/cut-wake.ts) and spray ice behind the puck. These effects follow the current puck position without changing the input.

In [Defender Rush](../src/rush-rink.ts), articulated [skaters](../src/rush-defender.ts) approach from both sides. Red zones and arrows show where each defender is headed, and open zones are green. On [stickhandling waves](./rush-pair.webp) the gold bullseye switches sides after the first crossing. The return sends the defender into the unused zone.

[Barlow](../public/fonts/Barlow-LICENSE.txt) and [Barlow Condensed](../public/fonts/BarlowCondensed-LICENSE.txt) are bundled through Fontsource under the SIL Open Font License.
