'use strict';
// Places, metres and directions. A place is [longitude, latitude]; a flat point is [east, north] in metres round one
// origin; a direction is [sin, cos], its east part and its north part.
const NORTH = 110540, EAST = 111320; // metres to a degree of latitude, and of longitude at the equator
const RAD = Math.PI / 180;

function flat(origin) {
  const lon = origin[0], lat = origin[1], east = EAST * Math.cos(lat * RAD);
  return place => [(place[0] - lon) * east, (place[1] - lat) * NORTH];
}
function unflat(origin) {
  const lon = origin[0], lat = origin[1], east = EAST * Math.cos(lat * RAD);
  return point => [lon + point[0] / east, lat + point[1] / NORTH];
}
function apart(a, b) {
  const east = (b[0] - a[0]) * EAST * Math.cos((a[1] + b[1]) / 2 * RAD), north = (b[1] - a[1]) * NORTH;
  return Math.sqrt(east * east + north * north);
}
function moved(place, dir, metres) {
  return unflat(place)([dir[0] * metres, dir[1] * metres]);
}
module.exports = { NORTH, EAST, flat, unflat, apart, moved };
