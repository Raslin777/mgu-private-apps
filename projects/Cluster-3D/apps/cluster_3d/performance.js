'use strict';

// Shared by Node 8 on the MGU and requestAnimationFrame in the PC tester.
// Only the Performance tab needs a sorted copy. The frame loop writes two numbers.
class FrameMonitor {
  constructor(readMemory) {
    this.intervals = new Float64Array(120);
    this.work = new Float64Array(this.intervals.length);
    this.readMemory = readMemory || (() => process.memoryUsage());
    this.memoryAt = -Infinity;
    this.reset();
  }

  reset() {
    this.last = null;
    this.next = 0;
    this.count = 0;
  }

  record(start, end) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      this.reset();
      return;
    }
    if (this.last !== null && start > this.last) {
      this.intervals[this.next] = start - this.last;
      this.work[this.next] = end - start;
      this.next = (this.next + 1) % this.intervals.length;
      this.count = Math.min(this.count + 1, this.intervals.length);
    } else {
      this.reset();
    }
    this.last = start;
  }

  snapshot(now) {
    if (now - this.memoryAt >= 1000 || now < this.memoryAt) {
      this.memoryAt = now;
      let mem;
      try { mem = this.readMemory(); } catch (e) { /* unavailable on this runtime */ }
      const bytes = n => Number.isFinite(n) && n >= 0 ? n : null;
      this.rss = bytes(mem && mem.rss);
      this.heap = bytes(mem && mem.heapUsed);
    }
    const data = { rss: this.rss, heap: this.heap, count: this.count, peaks: [] };
    if (!this.count) return data;
    let total = 0, work = 0;
    const sorted = [];
    for (let i = 0; i < this.count; i++) {
      const j = (this.next - this.count + i + this.intervals.length) % this.intervals.length;
      const ms = this.intervals[j];
      total += ms;
      work += this.work[j];
      sorted.push(ms);
      // A spike stays visible even when two adjacent intervals share a bar.
      const bar = Math.floor(i / 2);
      data.peaks[bar] = Math.max(data.peaks[bar] || 0, ms);
    }
    sorted.sort((a, b) => a - b);
    data.fps = this.count * 1000 / total;
    data.mean = total / this.count;
    data.work = work / this.count;
    data.p95 = sorted[Math.ceil(this.count * .95) - 1];
    data.max = sorted[this.count - 1];
    return data;
  }
}

if (typeof module !== 'undefined') module.exports = FrameMonitor;
