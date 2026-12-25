'use strict';
/**
 * glide.js - even motion between two readings of the car.
 *
 * The car sends speed about 10 times a second and engine speed 10 to 20 times. A needle that hurries
 * to each reading and waits there for the next one moves 10 to 20 times a second, whatever the
 * display draws. A glide moves at an even pace and arrives about when the next reading is due.
 *
 * Arriving that late would leave the needle behind the car. So while the readings keep climbing or
 * falling, it aims past the newest one by part of the last step, and it comes back to the reading
 * itself when no other follows. It never aims further than LEAD of the smaller of the last two steps,
 * and not at all when the readings turn, jump or pause.
 */
const LONGEST = 130;  // ms: slower readings are not waited for
const SHORTEST = 16;
const PAUSE = 260;    // a longer gap is a steady value that changed, not the pace of the readings
const LATE = 1.12;    // readings do not come to the millisecond
const LEAD = 0.6;

class Glide {
  constructor(value) {
    this.value = value;
    this.from = this.aim = this.to = value;
    this.climb = 0;     // the last step between two readings
    this.age = null;    // ms since the newest reading came
    this.pace = 80;     // ms between readings, learned
  }

  // The value to show `dt` ms after the last call, given the newest reading. Takes the time passed
  // and not the time of day, which the head unit may set back while driving.
  step(reading, dt) {
    if (this.age === null) {
      this.value = this.from = this.aim = this.to = reading;
      this.age = 0;
      return reading;
    }
    this.age += dt;
    if (reading !== this.to) {
      const climb = reading - this.to, goesOn = this.age < PAUSE;
      if (goesOn) this.pace += (Math.max(SHORTEST, Math.min(LONGEST, this.age)) - this.pace) * 0.2;
      const lead = goesOn && climb * this.climb > 0 ? LEAD * Math.sign(climb) * Math.min(Math.abs(climb), Math.abs(this.climb)) : 0;
      this.from = this.value;
      this.to = reading;
      this.aim = Math.max(0, reading + lead);  // neither goes below zero
      this.climb = climb;
      this.age = 0;
    }
    const part = this.age / (this.pace * LATE);
    this.value = part <= 1 ? this.from + (this.aim - this.from) * part
      : this.aim + (this.to - this.aim) * Math.min(1, part - 1);
    return this.value;
  }
}

module.exports = { Glide };
