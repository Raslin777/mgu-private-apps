'use strict';
/**
 * online.js - the themes My Cluster can fetch: every library it knows (sources.js), read by one
 * store.js each, with one request under way at a time.
 *
 * Nothing is asked unless the driver turned "Online themes" on, the car is parked and the head
 * unit has internet for apps (the MGU Store's mgu-uplink, net.js). The page asks with look()
 * while a tab that shows online themes is up; nothing is asked in the background.
 *
 * The libraries a driver added are kept in the app's data folder (libraries.json) as
 * "owner/repository" names. Removing one leaves the themes that came from it in the car.
 *
 * Node 8: CommonJS, builtins only.
 */
const fs = require('fs');
const path = require('path');
const { Store, NO_INTERNET, PARKED_ONLY } = require('./store');
const { PREFIX } = require('./usb_themes');
const sources = require('./sources');

/** What statusOf says of a theme a library lists that the car already has as the library has it. */
const IN_CAR = ['installed', 'bundled'];

const LIBRARIES_FILE = 'libraries.json';
/** While a tab with online themes shows: look again this often (an inbox, a catalog that failed). */
const LOOK_MS = 15000;
/** A catalog on show is asked for again once it is this old (half a minute when a tab opens). */
const CATALOG_MS = 5 * 60 * 1000;
/** A catalog that did not come is asked for again after this long, or when a tab opens. */
const RETRY_MS = 60 * 1000;

/**
 * opts: { dataDir, library (ThemeLibrary), log, appVersion (the idv7lol version a package is
 *         measured against), userAgent, shaders, fonts, get(url, opts, cb), lease(), moving(),
 *         bundled: [ids], enabled(), onChange(), onInstalled(meta),
 *         sources(added) (tests: the list of sources in place of sources.allSources) }
 */
class Online {
  constructor(opts) {
    this.opts = opts;
    this.note = '';
    this.running = false; // a look is under way: its requests go one after another
    this.lookedAt = 0;
    this.added = this._readAdded();
    // the themes in the car, read for all the libraries together and kept a moment (the page
    // asks often)
    this.kept = { at: 0, list: null };
    const car = opts.library;
    this.car = {
      list: () => {
        const now = Date.now();
        if (!this.kept.list || now - this.kept.at > 2000 || now < this.kept.at)
          this.kept = { at: now, list: car.list() };
        return this.kept.list;
      },
      install: (checked, hash, source) => {
        this.kept.list = null;
        return car.install(checked, hash, source);
      },
    };
    this.stores = [];
    this._build();
  }

  _readAdded() {
    const out = [];
    try {
      const saved = JSON.parse(
        fs.readFileSync(path.join(this.opts.dataDir, LIBRARIES_FILE), 'utf8'),
      );
      (saved && Array.isArray(saved.libraries) ? saved.libraries : []).forEach((typed) => {
        const repo = sources.parseRepo(typed);
        if (!repo || out.length >= sources.MAX_ADDED) return;
        if (!out.some((r) => r.toLowerCase() === repo.toLowerCase())) out.push(repo);
      });
    } catch (_e) {
      /* no list yet */
    }
    return out;
  }

  _saveAdded() {
    const file = path.join(this.opts.dataDir, LIBRARIES_FILE);
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify({ v: 1, libraries: this.added }));
      fs.renameSync(file + '.tmp', file);
      return true;
    } catch (e) {
      if (this.opts.log) this.opts.log.warn('online: list not saved: ' + ((e && e.message) || e));
      return false;
    }
  }

  /** One store per source; a source that stays keeps its store and its catalog. */
  _build() {
    const o = this.opts;
    const list = o.sources ? o.sources(this.added) : sources.allSources(this.added);
    const old = this.stores;
    this.stores = list.map(
      (src) =>
        old.filter((s) => s.src.id === src.id)[0] ||
        new Store({
          source: src,
          dataDir: o.dataDir,
          library: this.car,
          log: o.log,
          appVersion: o.appVersion,
          userAgent: o.userAgent,
          shaders: o.shaders,
          fonts: o.fonts,
          get: o.get,
          lease: o.lease,
          moving: o.moving,
          bundled: o.bundled,
          onChange: () => this._changed(),
          onInstalled: (meta) => {
            this.forget();
            if (o.onInstalled) o.onInstalled(meta);
          },
        }),
    );
    old.filter((s) => this.stores.indexOf(s) < 0).forEach((s) => s.cancel());
  }

  _changed() {
    try {
      if (this.opts.onChange) this.opts.onChange();
    } catch (e) {
      if (this.opts.log) this.opts.log.warn('online: ' + ((e && e.stack) || e));
    }
  }

  enabled() {
    return this.opts.enabled ? !!this.opts.enabled() : true;
  }

  /** '' when a library may be asked now, else why not. */
  blocked() {
    if (this.opts.moving && this.opts.moving()) return PARKED_ONLY;
    if (!(this.opts.lease && this.opts.lease())) return NO_INTERNET;
    return '';
  }

  /** Something is being fetched. */
  get busy() {
    return this.running || this.stores.some((s) => !!s.busy);
  }

  /** What was installed changed: every library looks at the car's themes afresh. */
  forget() {
    this.kept.list = null;
    this.stores.forEach((s) => {
      s.listed = null;
    });
  }

  /**
   * Ask the libraries: each catalog that is missing or old, then what a phone sent (idv7lol.com).
   * `opening`: a tab that shows online themes has just come up. Returns whether anything was
   * asked.
   */
  look(opening) {
    if (!this.enabled() || this.busy) return false;
    const now = Date.now();
    if (!opening && now >= this.lookedAt && now - this.lookedAt < LOOK_MS) return false;
    this.lookedAt = now;
    if (this.blocked()) return false;
    const stale = this.stores.filter((s) => {
      if (s.loaded) {
        const age = now - s.loadedAt;
        return age > CATALOG_MS || age < 0 || (opening && age > 30000);
      }
      const tried = now - s.triedAt;
      return opening || !s.triedAt || tried > RETRY_MS || tried < 0;
    });
    const steps = stale.map((s) => (next) =>
      s.refresh((err) => {
        if (!err && this.opts.log)
          this.opts.log.info('online: ' + s.src.name + ': ' + s.items.length + ' themes');
        next();
      }),
    );
    this.stores
      .filter((s) => s.src.phone)
      .forEach((s) =>
        steps.push((next) => {
          if (!s.loaded) return next();
          return s.checkInbox((_err, done) => {
            if (done && done.length) this.note = s.note;
            next();
          });
        }),
      );
    if (!steps.length) return false;
    this.running = true;
    const run = () => {
      const step = steps.shift();
      if (!step || !this.enabled()) {
        this.running = false;
        this._changed();
        return;
      }
      step(run);
    };
    run();
    return true;
  }

  /**
   * The themes on offer that are not in the car as they are offered, in the order of the
   * libraries: [{ key, source, store, item, status }] with status '' (not installed), 'update'
   * or 'other' (store.js statusOf). The same file offered by two libraries is listed once.
   */
  entries() {
    const out = [];
    const seen = Object.create(null);
    this.stores.forEach((s) => {
      s.items.forEach((item) => {
        const status = s.statusOf(item);
        if (IN_CAR.indexOf(status) >= 0) return;
        const file = item.id + ' ' + item.sha256;
        if (seen[file]) return;
        seen[file] = true;
        out.push({ key: s.src.id + '/' + item.id, source: s.src, store: s, item, status });
      });
    });
    return out;
  }

  /** How far the download of an entry is, 0..1, or null when it is not the one coming. */
  progressOf(entry) {
    const s = entry.store;
    return s.busy === entry.item.id && s.progress && s.progress.total
      ? s.progress.bytes / s.progress.total
      : null;
  }

  /** Download, check and save one entry. cb(err, meta). */
  install(entry, cb) {
    if (!this.enabled()) return cb && cb(new Error('Online themes are off.'));
    if (this.busy) return cb && cb(new Error('busy'));
    this.note = '';
    return entry.store.install(entry.item, (err, meta) => {
      this.forget();
      this.note = err ? '' : entry.store.note;
      this._changed();
      if (cb) cb(err, meta);
    });
  }

  /**
   * The names of the libraries whose list also has a theme of the car (its key, core.themeKeys):
   * one that came with the app under its id, or one that was installed as the very file the
   * library lists. Only libraries whose list is loaded count. The Themes tab says so, because a
   * theme the car has is not offered again and would otherwise seem to be missing.
   */
  alsoIn(key) {
    const k = String(key === undefined || key === null ? '' : key);
    const id = k.indexOf(PREFIX) === 0 ? k.slice(PREFIX.length) : k;
    if (!id) return [];
    return this.stores
      .filter(
        (s) =>
          s.loaded &&
          s.items.some((item) => item.id === id && IN_CAR.indexOf(s.statusOf(item)) >= 0),
      )
      .map((s) => s.src.name);
  }

  /**
   * The libraries as the Libraries tab lists them. count: the themes a library lists; inCar: how
   * many of them the car has already (they are not offered in the Themes tab).
   */
  summary() {
    return this.stores.map((s) => ({
      id: s.src.id,
      name: s.src.name,
      repo: s.src.repo,
      added: !!s.src.added,
      signed: s.src.signed !== false,
      loaded: s.loaded,
      count: s.items.length,
      inCar: s.items.filter((item) => IN_CAR.indexOf(s.statusOf(item)) >= 0).length,
      busy: !!s.busy,
      error: s.error,
    }));
  }

  /** The first thing that went wrong, as "library: what", or ''. */
  firstError() {
    const s = this.stores.filter((x) => x.error)[0];
    return s ? s.src.name + ': ' + s.error : '';
  }

  /** The page of a library for this car on a phone (idv7lol.com), or ''. */
  phoneUrl() {
    const s = this.stores.filter((x) => x.src.phone)[0];
    return s ? s.phoneUrl() : '';
  }

  /** Add a library by what the driver typed. Returns '' or why not. */
  add(typed) {
    const repo = sources.parseRepo(typed);
    if (!repo) return 'That is not a repository. Type it as owner/repository.';
    const src = sources.githubSource(repo);
    const same = (s) => s.src.id === src.id || s.src.base.toLowerCase() === src.base.toLowerCase();
    if (this.stores.some(same)) return repo + ' is in the list already.';
    if (this.added.length >= sources.MAX_ADDED)
      return 'No more than ' + sources.MAX_ADDED + ' added libraries. Remove one first.';
    this.added.push(repo);
    if (!this._saveAdded()) {
      this.added.pop();
      return 'The list could not be saved.';
    }
    this._build();
    this.lookedAt = 0;
    if (this.opts.log) this.opts.log.info('online: library added: ' + repo);
    this._changed();
    return '';
  }

  /** Take a library the driver added off the list (its themes in the car stay). '' or why not. */
  remove(id) {
    const store = this.stores.filter((s) => s.src.id === id && s.src.added)[0];
    if (!store) return 'Only a library you added can be removed.';
    const before = this.added;
    this.added = this.added.filter((repo) => sources.githubSource(repo).id !== id);
    if (!this._saveAdded()) {
      this.added = before;
      return 'The list could not be saved.';
    }
    try {
      fs.unlinkSync(path.join(this.opts.dataDir, store.src.stateFile));
    } catch (_e) {
      /* it never kept one */
    }
    this._build();
    if (this.opts.log) this.opts.log.info('online: library removed: ' + store.src.name);
    this._changed();
    return '';
  }

  /** Online themes were switched off, or the app stops: what is under way ends. */
  cancel() {
    this.stores.forEach((s) => s.cancel());
  }

  /** Called every second: a car that starts moving ends a download. */
  tick() {
    this.stores.forEach((s) => s.tick());
  }
}

module.exports = { Online, LIBRARIES_FILE, LOOK_MS, CATALOG_MS, RETRY_MS };
