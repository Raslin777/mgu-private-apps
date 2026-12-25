'use strict';
// The theme repository as the car sees it, served from the folder beside this project (or
// CLUSTER_THEMES_REPO). Used by the tests of themes that are downloads and not part of the app.
const fs = require('fs');
const os = require('os');
const path = require('path');

const folder = [process.env.CLUSTER_THEMES_REPO, path.join(__dirname, '../../Cluster-3D-Themes'),
  path.join(__dirname, '../../../../Cluster-3D-Themes')].filter(Boolean).find((d) => fs.existsSync(path.join(d, 'catalog.json')));
const BASE = 'https://raw.githubusercontent.com/Raslin777/Cluster-3D-Themes/HEAD/';
// The source has app.json, an unpacked release the kit's copy of it.
const versionOf = (app) => require(fs.existsSync(path.join(app, 'app.json')) ? path.join(app, 'app.json') : path.join(app, 'kit/app-spec.json')).version;

// change: { 'path in the repo': Buffer or Error } replaces what the server sends.
function connect(app, options) {
  const o = options || {};
  const { ThemeStore } = require(path.join(app, 'themes')), { RepoManager } = require(path.join(app, 'repos'));
  const dir = o.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
  const s = { dir: dir, asked: [], change: {}, log: { info() {}, warn(m) { s.warnings.push(m); } }, warnings: [] };
  s.store = new ThemeStore(dir, s.log);
  s.repos = new RepoManager({
    dataDir: dir, themeStore: s.store, log: s.log, readLease: () => null,
    version: o.version || versionOf(app),
    get: (url, opts, cb) => {
      const file = url.slice(BASE.length);
      s.asked.push(file);
      setImmediate(() => {
        const other = s.change[file];
        if (other instanceof Error) return cb(other);
        let body = other;
        if (!body) { try { body = fs.readFileSync(path.join(folder, file)); } catch (e) { return cb(new Error('404')); } }
        if (body.length > opts.maxBytes) return cb(new Error('too large'));
        cb(null, body);
      });
    },
  });
  s.files = () => { try { return fs.readdirSync(s.store.pictures).sort(); } catch (e) { return []; } };
  s.card = (id) => s.repos.remoteThemes().find((t) => t.id === id);
  return s;
}

// Installs a theme the way the Themes page does.
function install(app, id) {
  const s = connect(app);
  return s.repos.refreshAll().then(() => s.repos.installRemote(s.card(id)));
}

module.exports = { folder, connect, install };
