#!/bin/sh
# Rebuild every Crystal Deck texture from scratch. Needs Python 3.13 with
# bpy 5.3 (Blender), numpy, scipy, opencv-python, Pillow and OpenEXR, and
# BarlowSemiCondensed-SemiBold.ttf. About 25 minutes on two CPU cores.
set -e
cd "$(dirname "$0")"
mkdir -p work/final
SCALE=2 SPP=36 OUT=work/terrain.exr python3 terrain.py
python3 backdrop.py
export SCALE=2
MODE=base SPP=72 BD=work/bd0.exr OUT=work/final/upper.exr python3 upper.py
for k in 1 2 3 4; do MODE=sp$k SPP=64 BD=work/bd0.exr OUT=work/final/sp$k.exr python3 upper.py; done
MODE=base SPP=72 BD=work/final/upper.exr OUT=work/final/base.exr python3 lower.py
for k in 0 1; do
  MODE=red$k SPP=72 OUT=work/final/red$k.exr python3 upper.py
  MODE=temp$k SPP=96 OUT=work/final/temp$k.exr python3 lower.py
done
MODE=fuel SPP=96 OUT=work/final/fuel.exr python3 lower.py
python3 make_art.py
python3 pack.py work/final
[ -z "$1" ] || python3 make_type.py "$1" ../../apps/cluster_3d
