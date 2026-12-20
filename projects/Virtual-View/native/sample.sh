#!/bin/sh
# Encode one real photograph as one IDR access unit. See PHOTO.md.
set -eu
cd "$(dirname "$0")/.."
mkdir -p .cache
if [ -n "${1:-}" ]; then
    cp "$1" .cache/photo.jpg
else
    curl -fsSL 'https://upload.wikimedia.org/wikipedia/commons/c/cf/BMW_7_Series_G12_LCI_black_(2).jpg' -o .cache/photo.jpg
fi
echo 'ff6a876a2c5b6cbb6df3d842d6b739c9d93a4a0b1c3279a3c339e64a550c3168  .cache/photo.jpg' | sha256sum -c -
ffmpeg -nostdin -y -loglevel error -i .cache/photo.jpg -vf scale=960:720 -pix_fmt yuv420p -frames:v 1 -c:v libx264 -profile:v baseline -tune zerolatency -crf 15 -threads 1 -f h264 .cache/sample.h264
