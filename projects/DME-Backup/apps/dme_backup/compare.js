'use strict';
// Compares a file sent from the phone with the backup on the head unit, as
// the file's bytes arrive. The file is not kept: each piece is compared with
// the same place in the backup image and then dropped.
//
// Only what the backup holds is compared: the bytes the control unit let be
// read, and of those only the ones read so far. For the parts that cannot be
// read, the report says whether the file holds filler (69) there, as a
// flashing tool's stock backup does, or something else.
const fs = require('fs');
const crypto = require('crypto');
const layout = require('./layout');

const MAX_AREAS = 24;      // differing areas listed in the report
const JOIN = 16;           // differing bytes this close together count as one area

function count(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

class Comparer {
    // options: image (path of the backup image), done (readable bytes it holds),
    // complete (bool), sha256 (of the finished backup, or null), now()
    constructor(options) {
        this.fd = fs.openSync(options.image, 'r');
        this.cover = layout.covered(options.done);
        this.complete = !!options.complete;
        this.backupSha = options.sha256 || null;
        this.now = options.now || Date.now;
        this.at = 0;
        this.extra = 0;
        this.hash = crypto.createHash('sha256');
        this.scratch = Buffer.alloc(64 * 1024);
        this.regions = layout.REGIONS.map(r => ({
            key: r.key, name: r.name, readable: r.readable, from: r.start - layout.BASE, to: r.end - layout.BASE + 1,
            compared: 0, different: 0, notRead: 0, filler: 0, other: 0
        }));
        this.area = null;
        this.areas = [];
        this.areaCount = 0;
    }

    // The stretch of the image that begins at file offset "at" and is all of one kind.
    stretch(at) {
        const region = this.regions.filter(r => at >= r.from && at < r.to)[0];
        if (!region.readable) return { region: region, kind: 'closed', to: region.to };
        for (let i = 0; i < this.cover.length; i++) {
            const c = this.cover[i];
            if (at >= c.from && at < c.to) return { region: region, kind: 'read', to: Math.min(region.to, c.to) };
            if (c.from > at) return { region: region, kind: 'unread', to: Math.min(region.to, c.from) };
        }
        return { region: region, kind: 'unread', to: region.to };
    }

    write(chunk) {
        this.hash.update(chunk);
        let used = 0;
        while (used < chunk.length) {
            const at = this.at + used;
            if (at >= layout.IMAGE_SIZE) { this.extra += chunk.length - used; break; }
            const s = this.stretch(at);
            const n = Math.min(chunk.length - used, s.to - at);
            const piece = chunk.slice(used, used + n);
            if (s.kind === 'closed') {
                let filler = 0;
                for (let i = 0; i < n; i++) if (piece[i] === layout.FILL) filler++;
                s.region.filler += filler;
                s.region.other += n - filler;
            } else if (s.kind === 'unread') s.region.notRead += n;
            else this.match(piece, at, s.region);
            used += n;
        }
        this.at += chunk.length;
    }

    match(piece, at, region) {
        const n = piece.length;
        if (this.scratch.length < n) this.scratch = Buffer.alloc(n);
        for (let got = 0; got < n;) {
            const read = fs.readSync(this.fd, this.scratch, got, n - got, at + got);
            if (read <= 0) throw new Error('the backup image is shorter than it should be');
            got += read;
        }
        const mine = this.scratch.slice(0, n);
        region.compared += n;
        if (mine.equals(piece)) return;
        for (let i = 0; i < n; i++) {
            if (mine[i] === piece[i]) continue;
            region.different++;
            const offset = at + i;
            if (this.area && offset - this.area.to <= JOIN) { this.area.to = offset + 1; this.area.bytes++; }
            else { this.closeArea(); this.area = { from: offset, to: offset + 1, bytes: 1 }; }
        }
    }
    closeArea() {
        if (!this.area) return;
        this.areaCount++;
        if (this.areas.length < MAX_AREAS) this.areas.push(this.area);
        this.area = null;
    }

    abort() {
        if (this.fd === null) return;
        try { fs.closeSync(this.fd); } catch (e) { /* already closed */ }
        this.fd = null;
    }

    end() {
        this.closeArea();
        this.abort();
        const sum = key => this.regions.reduce((total, r) => total + r[key], 0);
        const result = {
            at: new Date(this.now()).toISOString(),
            size: this.at, sizeOk: this.at === layout.IMAGE_SIZE,
            compared: sum('compared'), different: sum('different'), notRead: sum('notRead'),
            closed: { bytes: sum('filler') + sum('other'), filler: sum('filler'), other: sum('other') },
            areaCount: this.areaCount,
            areas: this.areas.map(a => ({ from: layout.hex8(layout.BASE + a.from), to: layout.hex8(layout.BASE + a.to - 1), bytes: a.bytes })),
            regions: this.regions.map(r => ({ key: r.key, name: r.name, readable: r.readable, compared: r.compared, different: r.different, notRead: r.notRead, filler: r.filler, other: r.other })),
            sha256: this.hash.digest('hex'), backupSha256: this.backupSha, backupComplete: this.complete
        };
        result.identical = result.sizeOk && result.different === 0 && result.notRead === 0 && result.compared === layout.TOTAL;
        result.sameFile = !!this.backupSha && this.backupSha === result.sha256;
        result.headline = headline(result);
        result.lines = lines(result);
        return result;
    }
}

// One sentence: what the comparison found.
function headline(r) {
    if (!r.sizeOk) return 'Not compared: the file is ' + count(r.size) + ' bytes, a full image is ' + count(layout.IMAGE_SIZE) + '.';
    const part = r.notRead ? ' so far (' + count(r.notRead) + ' bytes are not read yet)' : '';
    if (r.different === 0) {
        return r.notRead ? 'No difference in the ' + count(r.compared) + ' bytes read' + part + '.' :
            'Identical: all ' + count(r.compared) + ' readable bytes are the same as in the file.';
    }
    return count(r.different) + ' of ' + count(r.compared) + (r.different === 1 ? ' bytes differs, in ' : ' bytes differ, in ') +
        count(r.areaCount) + (r.areaCount === 1 ? ' area' : ' areas') + part + '.';
}

// The report below the headline, one line of text each.
function lines(r) {
    if (!r.sizeOk) return [];
    const out = [];
    r.regions.filter(x => x.readable).forEach(x => {
        out.push(x.name + ': ' + (x.compared === 0 ? 'not read yet' : x.different === 0 ? 'same' : count(x.different) + (x.different === 1 ? ' byte differs' : ' bytes differ')) +
            (x.notRead && x.compared ? ' (' + count(x.notRead) + ' bytes not read yet)' : ''));
    });
    if (r.areaCount) {
        out.push('Where the file differs from the backup' + (r.areaCount > r.areas.length ? ' (the first ' + r.areas.length + ' of ' + count(r.areaCount) + ' areas)' : '') + ':');
        r.areas.forEach(a => out.push('  ' + a.from + (a.to === a.from ? '' : ' to ' + a.to) + '  ' + count(a.bytes) + (a.bytes === 1 ? ' byte' : ' bytes')));
    }
    out.push('Parts the control unit does not let be read (' + count(r.closed.bytes) + ' bytes), in the file: ' +
        (r.closed.other === 0 ? 'filler only, so nothing is missing from the comparison there' :
            count(r.closed.other) + ' bytes of data. The backup cannot hold these, so they are not compared'));
    out.push('SHA-256 of the file: ' + r.sha256);
    if (r.backupSha256) out.push('SHA-256 of the backup: ' + r.backupSha256 + (r.sameFile ? ' (the same file, byte for byte)' : ''));
    else out.push('The backup is not complete, so it has no SHA-256 yet.');
    return out;
}

module.exports = { Comparer, headline, lines, count, MAX_AREAS, JOIN };
