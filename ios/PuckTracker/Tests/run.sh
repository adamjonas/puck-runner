#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/puck-tracking-tests.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT
set -- Sources/PlayingSurface.swift Sources/TrackingQuality.swift Sources/BallTrackingCore.swift Sources/TouchCounter.swift Sources/SharedTrackerConfig.swift Sources/TrackerMessages.swift
if [ "$(uname -s)" = Darwin ]; then
  set -- "$@" Sources/PositionClassifier.swift
fi
swiftc -O -module-cache-path "$build_dir/cache" "$@" Tests/SyntheticImage.swift Tests/main.swift -o "$build_dir/tracking-tests"
"$build_dir/tracking-tests"
