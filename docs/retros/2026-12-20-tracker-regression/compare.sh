#!/bin/sh
# Runs two versions of the ball detector on the same simulated dim-room frames and
# prints how often each reports the ball in the right place.
#
#   sh compare.sh                                  old detector against the working tree's
#   sh compare.sh path/to/BallTrackingCore.swift   old detector against that file
#
# "Old" is the detector as committed in df6dc40, the closest source there is to the
# build that was on the phone on 18 December 2026. Takes a minute or two.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../.." && pwd)
new=${1:-$repo/ios/PuckTracker/Sources/BallTrackingCore.swift}
build=$(mktemp -d "${TMPDIR:-/tmp}/detector-compare.XXXXXX")
trap 'rm -rf "$build"' EXIT
mkdir "$build/old"
for file in BallTrackingCore PlayingSurface; do
  git -C "$repo" show "df6dc40:ios/PuckTracker/Sources/$file.swift" > "$build/old/$file.swift"
done
swiftc -O -parse-as-library -module-cache-path "$build/cache" \
  "$build/old/BallTrackingCore.swift" "$build/old/PlayingSurface.swift" \
  "$here/scene.swift" "$here/old_adapter.swift" -o "$build/old/compare"
swiftc -O -parse-as-library -module-cache-path "$build/cache" \
  "$new" "$repo/ios/PuckTracker/Sources/PlayingSurface.swift" "$repo/ios/PuckTracker/Tests/SyntheticImage.swift" \
  "$here/scene.swift" "$here/new_adapter.swift" -o "$build/compare"
"$build/old/compare"
"$build/compare"
"$build/compare" ycbcr
