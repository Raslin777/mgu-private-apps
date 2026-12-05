'use strict';
// Test stand-in for the kit's car reader (kit/runtime/car.js): a car that is switched on and idling.
class Car {
    constructor(ctx, groups, extra) {
        this.ctx = ctx;
        this.extra = extra;
        this.subs = [{ iface: 'test.Car', available: true, shutdown() {} }];
        this.lastCar = Date.now();
        Car.last = this;
    }
    setRedline() {}
    data() { return { demo: false, rpm: 900, speed: 0, condition: 10, conditionKnown: true }; }
    onSample(fn) { this.sample = fn; }
}
module.exports = Car;
