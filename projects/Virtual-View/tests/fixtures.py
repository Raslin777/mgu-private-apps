"""Produce independent and dependent startup samples from x264's open GOP."""
from pathlib import Path
import re

units = re.split(rb'\x00\x00\x00?\x01', Path('open.h264').read_bytes())[1:]
samples = {}
headers = []
for unit in units:
    kind = unit[0] & 31
    if kind == 9:
        headers = []
    if kind in (7, 8):
        headers.append(unit)
    if kind == 1:
        # Single slice starting at macroblock 0. x264 uses slice types 7 and 5.
        bits = f'{int.from_bytes(unit[1:3], "big"):016b}'
        if bits.startswith('10001000'):
            assert [h[0] & 31 for h in headers] == [7, 8]
            samples['intra'] = headers + [unit]
        if bits.startswith('100110'):
            samples['dependent'] = [unit]

for name in ('intra', 'dependent'):
    nals = samples[name]
    if name == 'dependent':
        nals = samples['intra'][:2] + nals
    Path(name + '.h264').write_bytes(b''.join(b'\0\0\0\1' + n for n in nals))

# Consecutive I pictures through frame_num rollover. Each has SPS and PPS.
frames = []
for unit in re.split(rb'\x00\x00\x00?\x01', Path('seq.h264').read_bytes())[1:]:
    kind = unit[0] & 31
    if kind == 9:
        headers = []
    elif kind in (7, 8):
        headers.append(unit)
    elif kind == 1 and unit[1] == 0x88:
        assert [h[0] & 31 for h in headers] == [7, 8]
        frames.append(b''.join(b'\0\0\0\1' + n for n in headers + [unit]))
assert len(frames) >= 30
for i, frame in enumerate(frames[:30]):
    Path(f'picture-{i}.h264').write_bytes(frame)

# Send real fragmented NALs through the mock AVB callback, including a
# duplicate and a timestamp change in place of the last marker.
with Path('rtp.bin').open('wb') as out:
    def emit(payload, seq, ts):
        wire = (b'\x80\x60' + (seq % 65536).to_bytes(2, 'big')
                + ts.to_bytes(4, 'big') + b'\0\0\0\1' + payload)
        out.write(len(wire).to_bytes(2, 'big') + wire)
    seq = 65532
    for nal in samples['intra'][:2]:
        emit(nal, seq, 9000)
        seq += 1
    nal = samples['intra'][2]
    for pos in range(1, len(nal), 1100):
        part = nal[pos:pos+1100]
        flags = (128 if pos == 1 else 0) | (64 if pos+len(part) == len(nal) else 0)
        payload = bytes([(nal[0] & 224) | 28, flags | 1]) + part
        emit(payload, seq, 9000)
        if pos == 1101:
            emit(payload, seq, 9000)
        seq += 1
    emit(samples['intra'][0], seq, 12000)
