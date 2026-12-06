'use strict';
/**
 * sources.js - where My Cluster looks for themes online. Each is one `source` that store.js reads:
 *
 *   the My Cluster library   a public repository of themes on GitHub (LIBRARY_REPO). Its catalog
 *                            is signed with the library's key (library_keys.js): what it lists
 *                            was let in by whoever keeps the library.
 *   a library the driver     any other public GitHub repository laid out the same way (themes/
 *   added                    and a catalog.json), named as owner/repository. Nobody signs it and
 *                            nobody looked at it: the app says so wherever it shows one.
 *   idv7lol.com              the store of the project this app is made from, its catalog signed
 *                            with idv7lol's keys (store_keys.js), with its page for a phone.
 *
 * Every GitHub library is read from one host, raw.githubusercontent.com, as plain files:
 * https://raw.githubusercontent.com/<owner>/<repository>/HEAD/catalog.json. Whatever a source is,
 * a theme from it passes the same check as one sent to the theme page before it is saved.
 *
 * Node 8: CommonJS, builtins only.
 */
const crypto = require('crypto');
const IDV7LOL_KEYS = require('./store_keys');
const LIBRARY_KEYS = require('./library_keys');

const RAW_HOST = 'raw.githubusercontent.com';
/** The repository of the library this app comes with. */
const LIBRARY_REPO = 'Raslin777/Cluster-Github-Themes';
/** How many libraries a driver can add. */
const MAX_ADDED = 5;
// GitHub's own rules for the two halves of a repository's name
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * "owner/repository" from what a driver typed: that, or the repository's address on github.com.
 * null for anything that is not one.
 */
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

/** A GitHub repository as a source. `more`: what the library this app comes with adds. */
function githubSource(repo, more) {
  const id = 'gh:' + repo.toLowerCase();
  return Object.assign(
    {
      id,
      name: repo,
      repo,
      base: 'https://' + RAW_HOST + '/' + repo + '/HEAD/',
      host: RAW_HOST,
      // a theme named by a whole address must be a file of this repository
      within: '/' + repo + '/',
      paths: true,
      keys: [],
      signed: false,
      signer: '',
      stateFile:
        'store-' + crypto.createHash('sha256').update(id).digest('hex').slice(0, 16) + '.json',
      phone: '',
      added: true,
    },
    more || {},
  );
}

/** The library this app comes with. */
function librarySource() {
  return githubSource(LIBRARY_REPO, {
    id: 'library',
    name: 'My Cluster library',
    keys: LIBRARY_KEYS,
    signed: true,
    signer: 'the My Cluster library',
    stateFile: 'store-library.json',
    added: false,
  });
}

/** idv7lol.com, as idv7lol's own app reads it. */
function idv7lolSource() {
  return {
    id: 'idv7lol',
    name: 'idv7lol.com',
    repo: '',
    base: 'https://www.idv7lol.com/car/v1/',
    host: 'www.idv7lol.com',
    within: '',
    paths: false,
    keys: IDV7LOL_KEYS,
    signed: true,
    signer: 'idv7lol',
    stateFile: 'store.json',
    phone: 'https://www.idv7lol.com/car/#',
    added: false,
  };
}

/**
 * All of them, in the order the app shows them: the library, what the driver added (`added`:
 * ["owner/repository"]), idv7lol.com.
 */
function allSources(added) {
  const out = [librarySource()];
  (added || []).forEach((repo) => {
    const s = githubSource(repo);
    if (!out.some((x) => x.id === s.id || x.base.toLowerCase() === s.base.toLowerCase())) out.push(s);
  });
  out.push(idv7lolSource());
  return out;
}

module.exports = {
  RAW_HOST,
  LIBRARY_REPO,
  MAX_ADDED,
  parseRepo,
  githubSource,
  librarySource,
  idv7lolSource,
  allSources,
};
