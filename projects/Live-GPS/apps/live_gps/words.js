'use strict';
// Numbers as people read them. units: 'mi' or 'km'.
const MILE = 1609.344, FOOT = 0.3048;

function distance(metres, units) {
  const m = Math.max(0, Number(metres) || 0);
  if (units === 'km') {
    if (m < 950) return Math.round(m / (m < 100 ? 10 : 50)) * (m < 100 ? 10 : 50) + ' m';
    return m < 9950 ? (Math.round(m / 100) / 10).toFixed(1) + ' km' : Math.round(m / 1000) + ' km';
  }
  const miles = m / MILE;
  if (miles < 0.095) return Math.round(m / FOOT / 50) * 50 + ' ft';
  return miles < 9.95 ? (Math.round(miles * 10) / 10).toFixed(1) + ' mi' : Math.round(miles) + ' mi';
}
function speed(kmh, units) { return Math.round(Math.max(0, Number(kmh) || 0) / (units === 'km' ? 1 : MILE / 1000)); }
function speedUnit(units) { return units === 'km' ? 'km/h' : 'mph'; }
// How long ago something was, in seconds.
function ago(seconds) {
  if (typeof seconds !== 'number' || !isFinite(seconds)) return '';
  const s = Math.max(0, seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  const days = Math.floor(s / 86400);
  return days + (days === 1 ? ' day ago' : ' days ago');
}
// How long something takes, in seconds.
function time(seconds) {
  const min = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  return min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
}

// ---- names ----
// A name as the head unit's fonts can show it. They have the plain letters only, and every other one would come out as a
// question mark. Accents are taken off (a Node without its language tables cannot do that by itself), other letters left
// out. A name in another script altogether is no name here: ''.
const FOLD = {};
('AÀÁÂÃÄÅĀĂĄ CÇĆĈĊČ DĎĐÐ EÈÉÊËĒĔĖĘĚ GĜĞĠĢ HĤĦ IÌÍÎÏĨĪĬĮİ JĴ KĶ LĹĻĽĿŁ NÑŃŅŇ OÒÓÔÕÖØŌŎŐ RŔŖŘ SŚŜŞŠȘ TŢŤŦȚ UÙÚÛÜŨŪŬŮŰŲ WŴ YÝŶŸ ZŹŻŽ '
  + 'aàáâãäåāăą cçćĉċč dďđð eèéêëēĕėęě gĝğġģ hĥħ iìíîïĩīĭįı jĵ kķ lĺļľŀł nñńņň oòóôõöøōŏő rŕŗř sśŝşšș tţťŧț uùúûüũūŭůűų wŵ yýÿŷ zźżž')
  .split(' ').forEach(set => set.split('').forEach((c) => { FOLD[c] = set[0]; }));
Object.assign(FOLD, { 'ß': 'ss', 'æ': 'ae', 'Æ': 'Ae', 'œ': 'oe', 'Œ': 'Oe', 'þ': 'th', 'Þ': 'Th', '‘': '\'', '’': '\'', '“': '"', '”': '"' });
const LACKS = /[^ -~°±²³·×–—…€]+/g, WORD = /[0-9A-Za-z]/;
// Without accents, as far as this Node can take a letter apart.
const bare = s => (typeof s.normalize === 'function' ? s.normalize('NFD') : s).replace(/[\u0300-\u036f]/g, '');
function plain(v) {
  if (typeof v !== 'string') return '';
  if (/^[!-~]+( [!-~]+)*$/.test(v)) return WORD.test(v) ? v : '';
  // A part in brackets with letters that the fonts lack is the same name in another script.
  const all = v.replace(/[\u00c0-\u024f\u2018-\u201d]/g, c => FOLD[c] || c).replace(/[\s\u0000-\u001f\u007f]+/g, ' ')
    .replace(/[([][^()[\]]*[)\]]/g, s => (bare(s).search(LACKS) < 0 ? s : ' ')).trim();
  const known = bare(all).replace(LACKS, ' ').replace(/ +/g, ' ').trim().replace(/^[([]([^()[\]]*)[)\]]$/, '$1');
  return WORD.test(known) && known.length * 2 >= all.length ? known : '';
}
module.exports = { distance, speed, speedUnit, ago, time, plain };
