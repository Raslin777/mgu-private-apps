'use strict';

// The kit reuses old speed/selector values in other samples. Observe the
// two original providers without creating another subscription or relying
// on a gauge's fallback value, demo input or an inferred neutral gear.
function parkInputs(ctx) {
  const speed = 'de.bmw.infotainment.vehicle.Vehicle2';
  const gear = 'de.bmw.infrastructure.VehicleInformation';
  let zero = false, park = false;
  const wrapped = Object.create(ctx);
  wrapped.signals = {
    watch(iface, instance, handlers, log, opts) {
      const tap = (key, check) => {
        const fn = handlers[key];
        if (fn) handlers[key] = v => { check(v || {}); return fn(v); };
      };
      if (iface === speed) tap('statusCarSpeed2', v => { zero = v.speedVehicleCentreOfGravity === 0; });
      if (iface === gear) {
        tap('statusGearboxDrive', v => {
          const s = v.statusActualStageDrive;
          park = s === 'P' || s === 1;
        });
        tap('DataPowerTrain2', v => {
          const s = v.statusGearSelectionDrive;
          park = s === 'P' || s === 3;
        });
      }
      return ctx.signals.watch(iface, instance, handlers, log, opts);
    },
  };
  return {
    ctx: wrapped,
    available(sub) {
      if (sub.available) return;
      if (sub.iface === gear) park = false;
      if (sub.iface === speed) zero = false;
    },
    parked(car) {
      const d = car.data();
      if (!d || d.demo || !car.subs) return false;
      const up = name => car.subs.some(s => s.iface === name && s.available && !s.error);
      if (!up(speed)) zero = false;
      if (!up(gear)) park = false;
      return zero && park && d.speed === 0 && d.stage === 'P' && (d.gear === 0 || d.gear === undefined);
    },
  };
}

const KEY = 'panelTakeOverStock';
class PanelTest {
  constructor(engine, vehicle, settings) {
    this.engine = engine;
    this.vehicle = vehicle;
    this.settings = settings;
    this.message = '';
    this.active = false;
    // A crash while armed must never enable the experiment on next start.
    if (settings.get(KEY) === 'on') settings.set(KEY, 'off');
    engine.cr.on('panelTestResult', result => {
      if (!this.pending) return;
      this.pending = false;
      this.message = String(result || 'No result').slice(0, 48);
    });
  }

  blocked() {
    const e = this.engine;
    if (!e.connected) return 'Renderer disconnected';
    if (!e.cr.panelTestOnce) return 'Needs Panel Test add-on and renderer 0.10.0';
    if (!e.panelContend) return 'Turn Panel Contend on first';
    if (!e.enabled() || !e.shown || !e.refs.backdrop || e.failed || e.heldUntil > e.now())
      return 'Wait for an active theme';
    if (e.hold() || e.panelLocked || (e.ccWindow && e.ccWindow.open)) return 'BMW lock or warning';
    if (!e.live() || !this.vehicle.parkedForTest || !this.vehicle.parkedForTest()) return 'Requires live Park and zero speed';
    return '';
  }

  select(on) {
    if (!on) {
      if (this.active) this.finish('Cancelled');
      return;
    }
    if (this.active) return;
    this.active = true;
    this.deadline = this.engine.now() + 30000;
    this.ref = this.engine.refs.backdrop;
    this.tick();
  }

  finish(message) {
    this.active = false;
    this.message = message;
    if (this.settings.get(KEY) === 'on') this.settings.set(KEY, 'off');
  }

  cancel(reason) {
    if (this.active) this.finish(reason);
    if (this.pending) {
      this.pending = false;
      this.message = 'Result unknown';
    }
  }

  tick() {
    const e = this.engine;
    const reason = this.blocked();
    if (reason) return this.finish(reason);
    if (this.ref !== e.refs.backdrop) return this.finish('Scene changed');
    if (e.now() >= this.deadline || e.now() < this.deadline - 30000) return this.finish('Expired without a request');
    if (e.now() < this.cooldown) return this.finish('Wait 30 seconds before retesting');
    if (e.panelState !== 'parked' || e.panelHolder !== 'stock' || e.cr.blocked) return;
    // Consume the user's one attempt. Never retry on loss, timeout or reconnect.
    this.pending = true;
    this.cooldown = e.now() + 30000;
    if (!e.cr.testPanelOnce(this.ref)) {
      this.pending = false;
      return this.finish('Renderer busy');
    }
    this.finish('Waiting for renderer');
  }

  status() {
    if (this.pending && this.engine.now() >= this.cooldown - 27000) this.cancel();
    if (this.active) return 'Armed for parked / stock   ' + Math.max(0, Math.ceil((this.deadline - this.engine.now()) / 1000)) + ' s';
    return this.message;
  }
}

module.exports = { parkInputs, PanelTest };
