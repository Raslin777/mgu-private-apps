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
grep -Fx 'ListenStream=/run/virtual-view-feed/ctl.sock' "$root/units/virtual-view-feed.socket"
grep -Fx 'ExecStart=/var/opt/virtual-view-feed/current/virtual-view-feed' "$root/units/virtual-view-feed.service"
mv "$root/files/virtual-view-feed" "$root/var/opt/virtual-view-feed/current/"
cp .cache/sample.h264 .cache/rtp.bin tests/client.cjs "$root/"
cc -O2 -Wall -Werror -fPIC -shared tests/bridge.c -o "$root/lib/libias-media_transport-avb_ufipc_bridge.so.1"
cc -O2 -Wall -Werror -fPIC -shared tests/intel.c -o "$root/lib/libmfxhw64.so"
ln -s libmfxhw64.so "$root/lib/libva.so.1"
ln -s libmfxhw64.so "$root/lib/libva-drm.so.1"
cc -O2 -Wall -Werror tests/activate.c -o "$root/activate"
cp "$(command -v node)" "$root/node"
for bin in "$root/node" "$root/activate"; do
    ldd "$bin" | awk '$2=="=>" && $3 ~ /^\// {print $3}' | while read -r lib; do cp -L "$lib" "$root/lib/"; done
    patchelf --set-interpreter /lib/ld-linux-x86-64.so.2 "$bin"
done
cp -L /lib64/ld-linux-x86-64.so.2 "$root/lib/"
for lib in libm.so.6 libdl.so.2 libc.so.6 libpthread.so.0; do cp -L "/lib/x86_64-linux-gnu/$lib" "$root/lib/"; done
printf 'FROM scratch\nCOPY . /\nENV LD_LIBRARY_PATH=/lib\n' > "$root/Dockerfile"
docker build --network none -q -t "$image" "$root"
for mode in ok rtp intel intel-rtp intel-busy intel-3d intel-side switch fail-init fail-sync fail-pool fail-vpp fail-bad fail-old fail-empty fail-busy wrong-user missing-registration missing-socket; do
    docker run --rm --network none --security-opt no-new-privileges -e "VV_FIXTURE=$mode" "$image" /activate "$mode"
done
