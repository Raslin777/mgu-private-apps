'use strict';
/**
 * repos.js - Community-extensible GitHub 3D Theme Repository client for Cluster 3D.
 *
 * Connects to:
 *   1. The official Cluster 3D Themes repository (DEFAULT_REPO), AND
 *   2. Any additional public GitHub repositories added by the user ("owner/repo" or github.com URL).
 *
 * Every repository is fetched over HTTPS from raw.githubusercontent.com/<owner>/<repo>/HEAD/catalog.json
 * using MGU's car-proven net.js (uplink.json DNS + clock-skew-safe TLS), and every downloaded theme
 * is SHA-256 verified and strictly validated by themes.js before installation.
 *
 * Strictly Node 8.16.2 compatible.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('./net');
const packs = require('./theme_packs');
const { MAX_THEME_BYTES, sanitizeTheme } = require('./themes');

const RAW_HOST = 'raw.githubusercontent.com';
const DEFAULT_REPO = 'Raslin777/Cluster-3D-Themes';
const MAX_ADDED_REPOS = 8;
const MAX_CATALOG_BYTES = 256 * 1024;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/** Parse "owner/repo" or "https://github.com/owner/repo" -> normalized "owner/repo" or null. */
function parseRepo(typed) {
  let s = String(typed === undefined || typed === null ? '' : typed).trim();
  s = s.replace(/^https?:\/\/(www\.)?github\.com\//i, '').replace(/^github\.com\//i, '');
  s = s.replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = s.split('/');
  if (parts.length !== 2) return null;
  const owner = parts[0];
  const repo = parts[1];
  if (!OWNER_RE.test(owner) || owner.indexOf('--') >= 0) return null;
  if (!REPO_RE.test(repo) || repo === '.' || repo === '..') return null;
  return owner + '/' + repo;
}

function repoBaseUrl(slug) {
  return 'https://' + RAW_HOST + '/' + slug + '/HEAD/';
}

class RepoManager {
  constructor(opts) {
    const o = opts || {};
    this.dataDir = o.dataDir || process.cwd();
    this.themeStore = o.themeStore;
    this.version = o.version || '0.0.0';
    this.installing = false;
    this.log = o.log || console;
    this.get = o.get || net.get;
    this.readLease = o.readLease || (() => net.readLease(this.dataDir));
    this.defaultRepo = o.defaultRepo || DEFAULT_REPO;
    this.file = path.join(this.dataDir, 'repos.json');
    this.onChange = o.onChange || (() => {});

    this.added = this._loadAdded();
    this.catalogs = new Map(); // slug.toLowerCase() -> { repo, name, state, error, updatedAt, themes[] }
    this.busy = false;
    this.note = '';
  }

  _loadAdded() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(raw)) {
        return raw.map(parseRepo).filter(Boolean).slice(0, MAX_ADDED_REPOS);
      }
    } catch (e) { /* first start */ }
    return [];
  }

  _saveAdded() {
    try {
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.added, null, 2), 'utf8');
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) {
      this.log.warn('Cluster 3D repos save: ' + String(e && e.message || e));
    }
  }

  listRepos() {
    const list = [{ repo: this.defaultRepo, official: true }];
    this.added.forEach((slug) => {
      if (slug.toLowerCase() !== this.defaultRepo.toLowerCase()) {
        list.push({ repo: slug, official: false });
      }
    });
    return list.map((r) => {
      const st = this.catalogs.get(r.repo.toLowerCase()) || {
        repo: r.repo,
        name: r.official ? 'Official 3D Themes' : r.repo,
        state: 'idle',
        error: '',
        themes: [],
      };
      return {
        repo: r.repo,
        official: r.official,
        name: st.name || r.repo,
        state: st.state,
        error: st.error || '',
        count: (st.themes || []).length,
      };
    });
  }

  addRepo(typed) {
    const slug = parseRepo(typed);
    if (!slug) return { ok: false, error: 'Use owner/repo (e.g. alice/bmw-3d-themes)' };
    if (slug.toLowerCase() === this.defaultRepo.toLowerCase() ||
        this.added.some((x) => x.toLowerCase() === slug.toLowerCase())) {
      return { ok: false, error: 'Repository already added' };
    }
    if (this.added.length >= MAX_ADDED_REPOS) {
      return { ok: false, error: 'Maximum ' + MAX_ADDED_REPOS + ' custom repos reached' };
    }
    this.added.push(slug);
    this._saveAdded();
    this.note = 'Added ' + slug;
    this.onChange('repos');
    return { ok: true, repo: slug };
  }

  removeRepo(slug) {
    const low = String(slug || '').toLowerCase();
    if (low === this.defaultRepo.toLowerCase()) {
      return { ok: false, error: 'Default repository cannot be removed' };
    }
    const before = this.added.length;
    this.added = this.added.filter((x) => x.toLowerCase() !== low);
    if (this.added.length === before) return { ok: false, error: 'Repository not found' };
    this.catalogs.delete(low);
    this._saveAdded();
    this.note = 'Removed ' + slug;
    this.onChange('repos');
    return { ok: true };
  }

  /** All remote themes currently discovered across connected repos. */
  remoteThemes() {
    const out = [];
    this.listRepos().forEach((r) => {
      const st = this.catalogs.get(r.repo.toLowerCase());
      if (!st || !Array.isArray(st.themes)) return;
      st.themes.forEach((t) => {
        out.push(Object.assign({}, t, {
          repo: r.repo,
          repoName: st.name || r.repo,
          official: r.official,
        }, t.assets && this.themeStore ? { _files: this.themeStore.pictures } : {}));
      });
    });
    return out;
  }

  _fetchBytes(url, maxBytes) {
    return new Promise((resolve, reject) => {
      const lease = this.readLease();
      const opts = {
        hosts: [RAW_HOST],
        maxBytes: maxBytes,
        dns: lease ? lease.dns : undefined,
        userAgent: 'cluster_3d',
      };
      this.get(url, opts, (err, buf) => {
        if (err) return reject(err);
        resolve(buf);
      });
    });
  }

  _fetchJson(url, maxBytes) {
    return this._fetchBytes(url, maxBytes).then((buf) => {
      try {
        return { buf: buf, json: JSON.parse(buf.toString('utf8')) };
      } catch (e) {
        throw new Error('invalid JSON from ' + url);
      }
    });
  }

  // Fetches the files that are not here yet, one at a time. Each is checked before it is saved.
  _fetchPictures(repo, style, items, tell) {
    const store = this.themeStore;
    const missing = items.filter((a) => !packs.has(store.pictures, a));
    return missing.reduce((before, item, i) => before.then(() => {
      if (tell) tell(i + 1, missing.length);
      return this._fetchBytes(repoBaseUrl(repo) + item.file, item.bytes);
    }).then((buf) => new Promise((resolve, reject) => {
      packs.check(style, item, buf, (err) => {
        if (err) return reject(err);
        try { store.savePicture(item, buf); resolve(); } catch (e) { reject(e); }
      });
    })), Promise.resolve());
  }

  // The images of online picture themes, once each. A card without one says so.
  _fetchPreviews() {
    const store = this.themeStore;
    if (!store || this.installing) return Promise.resolve();
    const online = this.remoteThemes().filter((t) => t.assets);
    const previews = (t) => t.assets.filter((a) => a.name.indexOf('preview_') === 0);
    store.keep = online.reduce((all, t) => all.concat(previews(t)), []);
    store.prune();
    return online.reduce((before, t) => before
      .then(() => this._fetchPictures(t.repo, t.style, previews(t)))
      .catch((e) => this.log.warn('Cluster 3D preview of ' + t.id + ': ' + String((e && e.message) || e))), Promise.resolve())
      .then(() => { if (online.length) this.onChange('repos'); });
  }

  refreshAll() {
    if (this.busy) return Promise.resolve();
    this.busy = true;
    this.note = 'Refreshing theme repositories...';
    this.onChange('repos');
    const repos = this.listRepos();

    const jobs = repos.map((r) => {
      const key = r.repo.toLowerCase();
      const url = repoBaseUrl(r.repo) + 'catalog.json';
      this.catalogs.set(key, {
        repo: r.repo,
        name: r.name,
        state: 'loading',
        error: '',
        themes: (this.catalogs.get(key) || {}).themes || [],
      });
      return this._fetchJson(url, MAX_CATALOG_BYTES)
        .then((res) => {
          const cat = res.json;
          if (!cat || cat.schema !== 'cluster3d-catalog-v1' || !Array.isArray(cat.themes)) {
            throw new Error('not a cluster3d-catalog-v1 manifest');
          }
          const valid = cat.themes.filter((t) =>
            t && typeof t.id === 'string' && typeof t.file === 'string' &&
            t.file.indexOf('..') < 0 && /^[a-zA-Z0-9._/-]+$/.test(t.file)
          );
          // Themes with their own pictures have a list of their own. Older apps do not
          // read it, so they never install one they cannot draw.
          (Array.isArray(cat.packs) ? cat.packs : []).forEach((t) => {
            if (t && typeof t.id === 'string' && typeof t.file === 'string' && t.file.indexOf('..') < 0 &&
                /^[a-zA-Z0-9._/-]+$/.test(t.file) && packs.offered(t, this.version)) {
              valid.push(Object.assign({}, t, { assets: packs.clean(t.assets, t.style) }));
            }
          });
          this.catalogs.set(key, {
            repo: r.repo,
            name: String(cat.name || r.repo).slice(0, 44),
            state: 'ok',
            error: '',
            updatedAt: Date.now(),
            themes: valid,
          });
        })
        .catch((e) => {
          this.catalogs.set(key, {
            repo: r.repo,
            name: r.name,
            state: 'error',
            error: String((e && e.message) || e).slice(0, 60),
            themes: [],
          });
        });
    });

    return Promise.all(jobs).then(() => {
      this.busy = false;
      const total = this.remoteThemes().length;
      this.note = total + ' online theme' + (total === 1 ? '' : 's') + ' across ' + repos.length + ' repo' + (repos.length === 1 ? '' : 's');
      this.onChange('repos');
      return this._fetchPreviews();
    });
  }

  installRemote(entry) {
    if (!entry || !entry.repo || !entry.file) {
      return Promise.reject(new Error('invalid remote theme entry'));
    }
    if (this.installing) return Promise.reject(new Error('another theme is downloading'));
    this.installing = true;
    if (this.themeStore) this.themeStore.holding = true;
    const over = () => {
      this.installing = false;
      if (this.themeStore) { this.themeStore.holding = false; this.themeStore.prune(); }
    };
    return this._install(entry).then((saved) => { over(); return saved; }, (e) => { over(); throw e; });
  }

  _install(entry) {
    const url = repoBaseUrl(entry.repo) + entry.file.replace(/^\/+/, '');
    this.note = 'Downloading ' + (entry.name || entry.id) + '...';
    this.onChange('repos');
    return this._fetchJson(url, MAX_THEME_BYTES).then((res) => {
      if (entry.sha256) {
        const actual = crypto.createHash('sha256').update(res.buf).digest('hex');
        if (actual.toLowerCase() !== String(entry.sha256).toLowerCase()) {
          throw new Error('SHA-256 mismatch for ' + entry.id);
        }
      }
      const theme = sanitizeTheme(res.json);
      return this._fetchPictures(entry.repo, theme.features.style, theme.assets || [], (n, of) => {
        this.note = 'Downloading ' + theme.name + ': picture ' + n + ' of ' + of;
        this.onChange('repos');
      }).then(() => {
        const saved = this.themeStore.install(res.json, entry.repo, entry.sha256);
        this.note = 'Installed ' + saved.name + ' from ' + entry.repo;
        this.onChange('themes');
        return saved;
      });
    });
  }
}

module.exports = {
  RAW_HOST,
  DEFAULT_REPO,
  MAX_ADDED_REPOS,
  parseRepo,
  repoBaseUrl,
  RepoManager,
};
