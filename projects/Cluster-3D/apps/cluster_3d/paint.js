'use strict';

// Display approximations of BMW paint codes. RGB is the body tint under
// neutral light. The fourth component controls the clearcoat reflection.
// The original black base and highlights live in the shaders.
const finishes = {
  '475': [0, 0, 0, 1],
  '300': [.89, .89, .87, .84],
  C4P: [.48, .51, .55, 1],
  C36: [.23, .22, .19, 1],
  C4A: [.55, .51, .45, 1],
  C31: [.035, .235, .68, 1],
  C3Z: [.022, .072, .245, 1],
  C4G: [.008, .365, .265, 1],
  C3G: [.82, .062, .026, 1],
  C4H: [.86, .94, .045, .84],
  X16: [.88, .89, .91, .26],
  X1E: [.06, .29, .66, .26],
};

function finish(code) {
  return Object.prototype.hasOwnProperty.call(finishes, code) ? finishes[code] : null;
}

// Two visible dropdowns edit the same per-model preferences. The kit
// persists additional keys in settings.json and refreshes dependent rows.
function connect(settings) {
  const garage = require('./garage');
  const themes = ['alpine', 'pacific'];
  const model = (theme) => garage.select(settings.get(theme + 'Vehicle'), theme === 'pacific');
  const key = (id) => 'vehiclePaint_' + id;
  function saved(id) {
    const code = settings.get(key(id));
    return finish(code) ? code : 'original';
  }
  let refreshing = false;
  function refresh() {
    refreshing = true;
    try {
      themes.forEach((theme) => {
        const name = theme + 'Paint', value = saved(model(theme));
        if (settings.get(name) !== value) settings.set(name, value);
      });
    } finally { refreshing = false; }
  }
  settings.onChange((name, code) => {
    if (refreshing) return;
    if (name === 'alpinePaint' || name === 'pacificPaint') {
      const id = model(name === 'alpinePaint' ? 'alpine' : 'pacific');
      settings.set(key(id), finish(code) ? code : 'original');
    } else if (name !== 'alpineVehicle' && name !== 'pacificVehicle') return;
    refresh();
  });
  refresh();
  return (id) => finish(saved(id));
}

module.exports = { finish, connect };

