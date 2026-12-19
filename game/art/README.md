# Puck Runner artwork

Preview [a run](./rink-preview.webp) or [a penalty shot](./penalty-preview.webp). Both 1440 × 900 stills show the game rendered with simulated input and stay out of the production bundle.

## Illustrations

The built-in ImageGen tool generated the four original illustrations. Each prompt file includes the full prompt and the WebP export settings. The game serves these files locally.

| Illustration | Game asset | Generation prompt |
| --- | --- | --- |
| Menu skater | [breakaway.webp](../public/art/breakaway.webp) | [Breakaway](./breakaway.txt) |
| Arena crowd | [stands.webp](../public/art/stands.webp) | [Stands](./stands.txt) |
| Results puck | [final-whistle.webp](../public/art/final-whistle.webp) | [Final whistle](./final-whistle.txt) |
| Penalty shot results | [last-line.webp](../public/art/last-line.webp) | [Last line](./last-line.txt) |

## Graphics and motion

The [wordmark](../src/wordmark.svg), [favicon](../public/favicon.svg) and [interface icons](../src/icons.ts) are original vector graphics. The [tracker mark](../../ios/PuckTracker/Assets.xcassets/TrackerMark.imageset/TrackerMark.svg) and [iPhone icon](../../ios/PuckTracker/Assets.xcassets/AppIcon.appiconset/Tracker-1024.png) use the same puck design. The [previous app icon](../../ios/PuckTracker/Artwork/OriginalAppIcon.png) is preserved outside the asset catalog.

The menu animates the lettering, puck, lights and ice chips separately. Three.js draws the [arena](../src/rink-view.ts), [puck](../src/avatar-view.ts), [trails](../src/puck-trail.ts) and [particles](../src/particle-effects.ts) in real time. The resurfacer and cracked ice use the existing [3D models](../public/models/). **Reduced effects** in the game settings disables decorative animation and camera movement while keeping the playfield in motion.

The [penalty rink](../src/penalty-rink.ts) features an articulated [goalie](../src/penalty-goalie.ts) and a [goal](../src/hockey-goal.ts) built from 3D geometry. The shooting guide, pad contact and final puck trajectory share the same [shot simulation](../src/penalty-series.ts).

[Barlow](../public/fonts/Barlow-LICENSE.txt) and [Barlow Condensed](../public/fonts/BarlowCondensed-LICENSE.txt) are bundled through Fontsource under the SIL Open Font License.
