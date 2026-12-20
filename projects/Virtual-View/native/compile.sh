#!/bin/sh
set -eu
cd "$(dirname "$0")"
: "${ZIG:=zig}"
: "${CODEC:?Set CODEC to the OpenH264 source folder}"
test "$(git -C "$CODEC" rev-parse HEAD)" = 1bca62311e447fd9c39fc93de2c4b96cd5ce971c
test "$("$ZIG" version)" = 0.13.0
target=x86_64-linux-gnu.2.27
make -C "$CODEC" -s -j4 USE_ASM=No CXX="$ZIG c++ -target $target -fno-sanitize=all" \
    CC="$ZIG cc -target $target -fno-sanitize=all" libdecoder.a libcommon.a
mkdir -p ../.cache
# A synthetic codec fixture is only used by the decoder test, never shipped.
ffmpeg -loglevel error -y -f lavfi -i 'testsrc2=size=960x720:rate=25' -frames:v 1 -c:v libx264 -profile:v baseline -tune zerolatency -threads 1 -qp 14 -pix_fmt yuv420p -f h264 ../.cache/sample.h264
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
