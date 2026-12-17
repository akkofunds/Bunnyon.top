#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
mkdir -p assets
trap 'rm -f assets/index.html assets/stream-test.js assets/stream-test.css assets/controls.js' EXIT
for f in index.html stream-test.js stream-test.css controls.js; do cp "../stream-site/$f" "assets/$f"; done
CGO_ENABLED=0 GOOS=windows GOARCH="${GOARCH:-amd64}" go build -trimpath -ldflags="-s -w" -o "${OUTPUT:-BunnyWindows.exe}" main.go
