#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/puck-tracking-tests.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT
# Only files with no UIKit, AVFoundation or Combine. They hold all the tracking logic.
set -- Sources/PlayingSurface.swift Sources/TrackingQuality.swift Sources/BallTrackingCore.swift Sources/TouchCounter.swift Sources/ClassifierCore.swift Sources/SharedTrackerConfig.swift Sources/TrackerMessages.swift Sources/OutboundQueue.swift Sources/CalibrationStore.swift
swiftc -O -module-cache-path "$build_dir/cache" "$@" Tests/SyntheticImage.swift Tests/main.swift -o "$build_dir/tracking-tests"
"$build_dir/tracking-tests"
