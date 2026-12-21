#!/bin/sh
# Optional macOS check. Only the generated input labels travel between processes.
set -eu
cd "$(dirname "$0")/.."
build=$(mktemp -d "${TMPDIR:-/tmp}/puck-shots.XXXXXX")
trap 'rm -rf "$build"' EXIT
(
  cd ../ios/PuckTracker
  swiftc -O -module-cache-path "$build/cache" \
    Sources/PlayingSurface.swift Sources/BallTrackingCore.swift \
    Sources/SharedTrackerConfig.swift Sources/TouchCounter.swift Sources/ClassifierCore.swift \
    Tests/SyntheticImage.swift Tests/PenaltyShots.swift -o "$build/inputs"
)
# The game reads its confidence thresholds from ../shared, so compile from the repo root.
node_modules/.bin/tsc --skipLibCheck --target ES2022 --module commonjs --strict \
  --resolveJsonModule --esModuleInterop --rootDir .. --outDir "$build/out" scripts/check-penalty-tracker.ts
"$build/inputs" | node "$build/out/game/scripts/check-penalty-tracker.js"
