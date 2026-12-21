#!/bin/sh
set -eu
lab=$(mktemp -d)
cp tests/boot/* "$lab/"
mkdir "$lab/candidate"
tar xf dist/virtual-view-feed@*.tgz -C "$lab/candidate" units files/virtual-view-feed
tar xf dist/virtual_view@*.tgz -C "$lab/candidate" package/javascript/feed.js
cd "$lab"
for id in virtual_view virtual-view-feed; do
    file="$id@0.5.13.tgz"
    curl -fsSL --retry 3 "https://github.com/Raslin777/mgu-private-apps/releases/download/virtual-view-v0.5.13/$file" -o "$file"
done
echo '5d5dd641e7e05ef93f1842a8f50604d6c19f5b461e5324e32a8f9f2cd463008e  virtual_view@0.5.13.tgz' | sha256sum -c -
echo '9fd08692e96386923371d6641ec4fc48201ef8444360fbc0212f38676a11d8e9  virtual-view-feed@0.5.13.tgz' | sha256sum -c -
tar xf virtual_view@0.5.13.tgz package/javascript/feed.js
tar xf virtual-view-feed@0.5.13.tgz units files/virtual-view-feed
docker build -t vv-boot .
docker run --rm --network none vv-boot | tee serial.log
grep -q 'PASS boot test' serial.log
