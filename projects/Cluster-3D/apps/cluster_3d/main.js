'use strict';
/**
 * main.js - Cluster 3D iDrive 7 app entrypoint.
 * Supports an optional Performance tab, live theme hot-swapping, and adding/removing
 * community GitHub 3D theme repositories directly from the car.
 */
const mgu = require('./kit/mgu');
const { makeCore } = require('./core');
const page = require('./page');

mgu.run({
  async background(bg) {
    return makeCore(bg);
  },

  async start(ctx) {
    const core = ctx.background || makeCore(ctx);
    let tab = core.engine.monitor ? page.PERFORMANCE : 0;
    let themePage = 0;
    let repoPage = 0;
    let online = false;
    let expanded = null;
    let typing = null;
    let note = '';
    let dirty = true;
    let lastPage = 0;

    function movePage(step) {
      if ((tab !== 1 && tab !== 2) || expanded || typing !== null) return false;
      const current = tab === 1 ? themePage : repoPage;
      const next = Math.max(0, Math.min(lastPage, current + step));
      if (next === current) return false;
      if (tab === 1) themePage = next;
      else repoPage = next;
      dirty = true;
      return true;
    }

    core.onChange((key) => {
      if (key === 'restored' || key === 'panelTakeOverStock') {
        tab = 0;
        note = '';
        expanded = typing = null;
      }
      if (key === 'performanceMonitor') {
        tab = core.engine.monitor ? page.PERFORMANCE : 0;
        typing = null;
      }
      dirty = true;
    });

    const setNote = (msg) => {
      note = msg;
      dirty = true;
    };

    const handleAction = (action, payload) => {
      if (action === 'tab') {
        tab = payload;
        expanded = null;
        typing = null;
        dirty = true;
      } else if (action === 'toggleShow') {
        core.toggleShow();
      } else if (action === 'themeGroup') {
        online = payload;
        themePage = 0;
        expanded = null;
        setNote('');
      } else if (action === 'previewTheme') {
        expanded = payload;
        dirty = true;
      } else if (action === 'applyTheme') {
        expanded = null;
        core.selectTheme(payload);
        setNote('Selected theme: ' + payload);
      } else if (action === 'deleteTheme') {
        if (core.moving()) return setNote('Stop the car before deleting themes.');
        core.themeStore.remove(payload);
        expanded = null;
        setNote('Removed theme: ' + payload);
      } else if (action === 'installRemote') {
        if (core.moving()) return setNote('Stop the car before installing online themes.');
        core.repos.installRemote(payload)
          .then((saved) => {
            expanded = null;
            online = false;
            themePage = 0;
            core.selectTheme(saved.id);
            setNote('Installed & applied: ' + saved.name);
          })
          .catch((e) => setNote('Install failed: ' + String((e && e.message) || e)));
      } else if (action === 'refreshRepos') {
        if (core.moving()) return setNote('Stop the car before refreshing repos.');
        core.repos.refreshAll();
        dirty = true;
      } else if (action === 'startAddRepo') {
        if (core.moving()) return setNote('Stop the car before adding a repository.');
        typing = '';
        note = '';
        dirty = true;
      } else if (action === 'removeRepo') {
        if (core.moving()) return setNote('Stop the car before removing a repository.');
        const res = core.repos.removeRepo(payload);
        setNote(res.ok ? 'Removed ' + payload : res.error);
      } else if (action === 'kbChar') {
        if (typing !== null && typing.length < 80) typing += payload;
        dirty = true;
      } else if (action === 'kbBack') {
        if (typing !== null) typing = typing.slice(0, -1);
        dirty = true;
      } else if (action === 'kbClear') {
        typing = '';
        dirty = true;
      } else if (action === 'kbCancel') {
        typing = null;
        dirty = true;
      } else if (action === 'kbSubmit') {
        const res = core.repos.addRepo(typing);
        if (!res.ok) return setNote(res.error);
        typing = null;
        setNote('Added ' + res.repo + ' — refreshing...');
        core.repos.refreshAll();
      } else if (action === 'repoPage') {
        movePage(payload);
      } else if (action === 'themePagePrev' || action === 'themePageNext') {
        movePage(action === 'themePagePrev' ? -1 : 1);
      }
    };

    // Hardware iDrive bar buttons
    ctx.ui.onClick('BTN_SHOW', () => core.toggleShow());
    ctx.ui.onClick('BTN_BC', () => core.cycleBcPage());
    ctx.ui.onClick('BTN_TAB', () => {
      expanded = null;
      tab = (tab + 1) % page.tabsFor(!!core.engine.monitor).length;
      typing = null;
      dirty = true;
    });
    ctx.ui.onClick('BTN_THEME', () => core.cycleTheme());

    const bind = require('./navigation')(ctx, handleAction, movePage);
    if (ctx.onLayout) ctx.onLayout(() => { dirty = true; });

    let lastDraw = 0;
    ctx.loop('MAIN', 4, () => {
      const now = Date.now();
      if (!dirty && now - lastDraw < 500) return undefined;
      dirty = false;
      lastDraw = now;
      const cv = ctx.canvas(page.W, page.H);
      const themes = core.themeStore.list();
      const remoteThemes = core.repos.remoteThemes().filter(r => !themes.some(t => !t._bundled && t.id === r.id));
      const repos = core.repos.listRepos();
      const themeLast = Math.max(0, Math.ceil((online ? remoteThemes : themes).length / 3) - 1);
      const repoLast = Math.max(0, Math.ceil(repos.length / 5) - 1);
      themePage = Math.min(themePage, themeLast);
      repoPage = Math.min(repoPage, repoLast);
      lastPage = tab === 1 ? themeLast : tab === 2 ? repoLast : 0;
      const res = page.drawPage(cv, {
        version: core.version,
        tab: tab,
        themePage: themePage,
        repoPage: repoPage,
        online: online,
        expanded: expanded,
        typing: typing,
        note: note || core.repos.note,
        showing: core.showing(),
        displaySettings: core.displaySettings(),
        activeThemeId: core.activeTheme().id,
        themes, availableThemes: remoteThemes, repos,
        engine: core.engine.status(tab === page.PERFORMANCE),
        vehicle: core.vehicle.status(),
      });
      bind(cv, res.hits, lastPage > 0 && !expanded && typing === null);
      return ctx.ui.image('MAIN_GFX', cv);
    });
  },
});
