'use strict';
// Where the engine control unit's flash lies, and which parts of it a
// diagnostic client is allowed to read.
//
// The numbers come from a static trace of one software version of this
// control unit (DME 8.8T.0 / Bosch MG1CS201, on a 2020 750i). Nothing here
// has been tried on a car. A control unit with other software may answer
// "refused" for an address in these ranges; the backup then stops and says
// which address.

const DME = 0x12;               // diagnostic address of the engine control unit
const BASE = 0x80000000;        // address of the first byte of the image file
const IMAGE_SIZE = 0x800000;    // 8 MiB: the file holds 80000000 to 807FFFFF
const FILL = 0x69;              // what stands in the file where nothing can be read

// The two address ranges the control unit lets a client read, both ends included.
const RANGES = Object.freeze([
    Object.freeze({ start: 0x80028000, end: 0x8005FFFF }),
    Object.freeze({ start: 0x80080000, end: 0x807FFFFF })
]);

// The whole image, split into named parts for the comparison report.
const REGIONS = Object.freeze([
    Object.freeze({ key: 'closedLow', name: 'Not readable (80000000-80027FFF)', start: 0x80000000, end: 0x80027FFF, readable: false }),
    Object.freeze({ key: 'lower', name: 'Lower block (80028000-8005FFFF)', start: 0x80028000, end: 0x8005FFFF, readable: true }),
    Object.freeze({ key: 'closedMid', name: 'Not readable (80060000-8007FFFF)', start: 0x80060000, end: 0x8007FFFF, readable: false }),
    Object.freeze({ key: 'program', name: 'Program (80080000-806FFFFF)', start: 0x80080000, end: 0x806FFFFF, readable: true }),
    Object.freeze({ key: 'calibration', name: 'Calibration (80700000-807FFFFF)', start: 0x80700000, end: 0x807FFFFF, readable: true })
]);

// The largest block one request may ask for. Over the head unit an answer may
// be 4088 bytes at most, one of which is the answer's service byte.
const MAX_BLOCK = 4087;
// Block sizes tried in turn when answers of the larger size do not arrive.
const LADDER = Object.freeze([4087, 2040, 1016, 504, 248, 120]);
// Consecutive requests ask for sizes that differ (see backup.js).
const ROTATE = 8;

const TOTAL = RANGES.reduce((sum, r) => sum + (r.end - r.start + 1), 0);

// Index of the range that holds all of [address, address + size), or -1.
function rangeOf(address, size) {
    if (!Number.isInteger(address) || !Number.isInteger(size) || size < 1) return -1;
    for (let i = 0; i < RANGES.length; i++) {
        if (address >= RANGES[i].start && address + size - 1 <= RANGES[i].end) return i;
    }
    return -1;
}

// The readable bytes are read in address order. "done" counts how many of
// them have been read; these two turn that count into the next address and
// into how many bytes are left in that address's range.
function addressAt(done) {
    let left = done;
    for (let i = 0; i < RANGES.length; i++) {
        const length = RANGES[i].end - RANGES[i].start + 1;
        if (left < length) return RANGES[i].start + left;
        left -= length;
    }
    return null;
}
function roomAt(address) {
    const i = rangeOf(address, 1);
    return i < 0 ? 0 : RANGES[i].end - address + 1;
}

// The parts of the image, as file offsets [from, to), that "done" bytes cover.
function covered(done) {
    const list = [];
    let left = done;
    for (let i = 0; i < RANGES.length && left > 0; i++) {
        const length = RANGES[i].end - RANGES[i].start + 1;
        const part = Math.min(left, length);
        list.push({ from: RANGES[i].start - BASE, to: RANGES[i].start - BASE + part });
        left -= part;
    }
    return list;
}

function hex8(n) { return ('00000000' + (n >>> 0).toString(16).toUpperCase()).slice(-8); }

module.exports = { DME, BASE, IMAGE_SIZE, FILL, RANGES, REGIONS, MAX_BLOCK, LADDER, ROTATE, TOTAL, rangeOf, addressAt, roomAt, covered, hex8 };
