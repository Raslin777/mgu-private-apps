#!/bin/sh
# Exercise the actual two archives. Build an offline, disposable Linux test
# filesystem with the MGU interpreter path, no /lib64 and no vehicle files.
set -eu
root=$(mktemp -d)
chmod 755 "$root"
image="vv-test-$$"
trap 'rm -rf "$root"; docker image rm "$image" >/dev/null 2>&1 || true' EXIT
mkdir -p "$root/lib" "$root/run/virtual-view-feed" "$root/var/opt/virtual-view-feed/current" "$root/var/opt/public/oap/oap_12201/data/apps"
tar -xzf dist/virtual-view-feed@*.tgz -C "$root"
tar -xzf dist/virtual_view@*.tgz -C "$root" package/javascript/feed.js
socket=$(sed -n 's/^ListenStream=//p' "$root/units/virtual-view-feed.socket")
test "$socket" = /dev/shm/virtual-view-feed/ctl.sock
grep -Fx 'SocketMode=0660' "$root/units/virtual-view-feed.socket"
grep -Fx 'SocketGroup=tm_oap_app' "$root/units/virtual-view-feed.socket"
grep -Fx 'WantedBy=sockets.target' "$root/units/virtual-view-feed.socket"
grep -Fx 'Requires=virtual-view-feed.socket' "$root/units/virtual-view-feed.service"
grep -Fx 'ExecStart=/var/opt/virtual-view-feed/current/virtual-view-feed' "$root/units/virtual-view-feed.service"
mv "$root/files/virtual-view-feed" "$root/var/opt/virtual-view-feed/current/"
cp .cache/sample.h264 .cache/rtp.bin tests/client.cjs tests/overlap.cjs "$root/"
# Verify the old and new packages against the same overlapping clients.
baseline=""
if [ -n "${VV_BASELINE:-}" ]; then
    tar -xOf "$VV_BASELINE/virtual-view-feed@0.5.12.tgz" files/virtual-view-feed > "$root/baseline"
    tar -xOf "$VV_BASELINE/virtual_view@0.5.12.tgz" package/javascript/feed.js > "$root/previous.js"
    chmod 755 "$root/baseline"
    baseline=baseline
fi
cc -O2 -Wall -Werror -fPIC -shared tests/bridge.c -o "$root/lib/libias-media_transport-avb_ufipc_bridge.so.1"
cc -O2 -Wall -Werror -fPIC -shared tests/intel.c -o "$root/lib/libmfxhw64.so"
ln -s libmfxhw64.so "$root/lib/libva.so.1"
ln -s libmfxhw64.so "$root/lib/libva-drm.so.1"
cc -O2 -Wall -Werror tests/activate.c -o "$root/activate"
cp "$(command -v node)" "$root/node"
cp "$(command -v systemd-socket-activate)" "$root/listen"
for bin in "$root/node" "$root/activate" "$root/listen"; do
    ldd "$bin" | awk '$2=="=>" && $3 ~ /^\// {print $3}' | while read -r lib; do cp -L "$lib" "$root/lib/"; done
    patchelf --set-interpreter /lib/ld-linux-x86-64.so.2 "$bin"
done
cp -L /lib64/ld-linux-x86-64.so.2 "$root/lib/"
for lib in libm.so.6 libdl.so.2 libc.so.6 libpthread.so.0; do cp -L "/lib/x86_64-linux-gnu/$lib" "$root/lib/"; done
printf 'FROM scratch\nCOPY . /\nENV LD_LIBRARY_PATH=/lib\n' > "$root/Dockerfile"
docker build --network none -q -t "$image" "$root"
for mode in $baseline overlap ok standby late stall legacy repeat rtp intel intel-rtp intel-busy intel-notice intel-once intel-noidr intel-late intel-3d intel-side switch fail-init fail-sync fail-pool fail-vpp fail-bad fail-old fail-empty fail-busy wrong-user untrusted-registration missing-registration missing-socket missing-file wrong-owner denied; do
    docker run --rm --network none --security-opt no-new-privileges -e "VV_FIXTURE=$mode" "$image" /activate "$mode" "$socket"
done
