'use strict';
// Test stand-in for the kit's read-only diagnostic link: counts how often one is opened.
class ReadOnlyDiag {
    constructor() { ReadOnlyDiag.opened++; }
    init() { return Promise.resolve(); }
    wake() {}
}
ReadOnlyDiag.opened = 0;
module.exports = { ReadOnlyDiag };
