#!/bin/sh
set -eu
project=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
for arch in arm64 x86_64; do
  /usr/bin/xcrun swiftc -swift-version 5 -O -target "${arch}-apple-macos14.0" -module-cache-path "$stage/cache-$arch" "$project/native/ColorPage.swift" -o "$stage/$arch"
done
/usr/bin/lipo -create "$stage/arm64" "$stage/x86_64" -output "$stage/ResolveColorPage"
/usr/bin/codesign --force --sign - --identifier com.lightlab.hubble.resolve-color-page "$stage/ResolveColorPage"
cp "$stage/ResolveColorPage" "$project/helpers/ResolveColorPage.bin"
