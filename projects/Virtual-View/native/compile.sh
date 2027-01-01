#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${ZIG:=zig}"
: "${CODEC:?Set CODEC to the OpenH264 source folder}"
test "$(git -C "$CODEC" rev-parse HEAD)" = 1bca62311e447fd9c39fc93de2c4b96cd5ce971c
test "$("$ZIG" version)" = 0.13.0
target=x86_64-linux-gnu.2.27
mkdir -p ../.cache
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone -q --no-local --no-checkout "$CODEC" "$work"
git -C "$work" checkout -q --detach "$(git -C "$CODEC" rev-parse HEAD)"
CODEC=$work
codec_check() {
    make -C "$CODEC" -s -j4 USE_ASM=Yes CXX="$ZIG c++ -target $target -fno-sanitize=all" \
        CC="$ZIG cc -target $target -fno-sanitize=all" libdecoder.a libcommon.a
    "$ZIG" c++ -target "$target" -O2 -fno-sanitize=all -std=c++14 -I"$CODEC/codec/api" \
        ../tests/codec.cpp "$CODEC/libdecoder.a" "$CODEC/libcommon.a" -lpthread -lm -o ../.cache/test-codec
    (cd ../.cache && ./test-codec "$@")
}
# A synthetic codec fixture is only used by the decoder test, never shipped.
ffmpeg -loglevel error -y -f lavfi -i 'testsrc2=size=960x720:rate=25' -frames:v 1 -c:v libx264 -profile:v baseline -tune zerolatency -threads 1 -qp 14 -pix_fmt yuv420p -f h264 ../.cache/sample.h264
ffmpeg -loglevel error -y -f lavfi -i 'testsrc2=size=1280x480:rate=30' -frames:v 7 -c:v libx264 -preset fast \
    -x264-params 'keyint=3:min-keyint=3:scenecut=0:open-gop=1:bframes=1:b-adapt=0:threads=1:repeat-headers=1:aud=1' \
    -pix_fmt yuv420p -f h264 ../.cache/open.h264
# Only the I pictures are references here. Dropping the intervening disposable
# B pictures leaves consecutive non-IDR reference frame numbers.
ffmpeg -loglevel error -y -f lavfi -i 'testsrc2=size=1280x480:rate=30' -frames:v 67 -c:v libx264 -preset fast \
    -x264-params 'keyint=2:min-keyint=2:scenecut=0:open-gop=1:bframes=1:b-pyramid=none:b-adapt=0:threads=1:repeat-headers=1:aud=1' \
    -pix_fmt yuv420p -f h264 ../.cache/seq.h264
(cd ../.cache && python3 ../tests/fixtures.py && ffmpeg -loglevel error -y -i intra.h264 -frames:v 1 -pix_fmt yuv420p -f rawvideo reference.yuv)
codec_check
patch -d "$CODEC" -p1 --fuzz=0 < openh264-intra.patch
codec_check patched
for build in receiver test-packets; do
    flags=""
    source=receiver.cpp
    if [ "$build" = test-packets ]; then source=../tests/packets.cpp; fi
    "$ZIG" c++ -target "$target" -O2 -fno-sanitize=all -fstack-protector-strong -std=c++14 -Wall -Wextra -Werror \
        -I"$CODEC/codec/api" $flags "$source" "$CODEC/libdecoder.a" "$CODEC/libcommon.a" \
        -lpthread -lm -ldl -Wl,-z,relro,-z,now -s -o "../.cache/$build"
done
# The MGU has /lib, not the x86-64 desktop loader directory. Leave the
# host-only packet test on the host interpreter.
patchelf --set-interpreter /lib/ld-linux-x86-64.so.2 ../.cache/receiver
(cd ../.cache && ./test-packets)
