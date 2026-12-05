'use strict';
// Test stand-in for the kit's identifier reader: counts the values asked of the engine unit.
class DidReader {
    constructor() { this.raws = {}; this.pick = {}; }
    key() { return 'k'; }
    value(name) { DidReader.asked.push(name); return Promise.resolve(null); }
}
DidReader.asked = [];
module.exports = { DidReader };
