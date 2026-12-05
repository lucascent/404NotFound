// Where the sun is, and which frame of a dynamic wallpaper was drawn for a sun there.
//
// Each frame records the sun's altitude and azimuth. The panel shows the frame closest
// to the current sun position so the scene follows the season's sunrise and sunset.

const RAD = Math.PI / 180;

// Solar altitude and azimuth in degrees (azimuth from north, clockwise), after the NOAA solar
// calculator. Good to a fraction of a degree, which is far finer than the frames are apart.
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const L0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const C = Math.sin(M * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * t)
    + Math.sin(3 * M * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));

  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime = 4 / RAD * (y * Math.sin(2 * L0 * RAD) - 2 * e * Math.sin(M * RAD)
    + 4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD)
    - 0.5 * y * y * Math.sin(4 * L0 * RAD) - 1.25 * e * e * Math.sin(2 * M * RAD));

  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolar = (((utcMinutes + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const hourAngle = trueSolar / 4 < 0 ? trueSolar / 4 + 180 : trueSolar / 4 - 180;

  const phi = lat * RAD;
  const cosZenith = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle * RAD);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const altitude = 90 - zenith / RAD;

  const azDen = Math.cos(phi) * Math.sin(zenith);
  let azimuth;
  if (Math.abs(azDen) < 1e-9) {
    azimuth = lat > 0 ? 180 : 0;
  } else {
    const cosAz = (Math.sin(phi) * Math.cos(zenith) - Math.sin(decl)) / azDen;
    const a = Math.acos(Math.min(1, Math.max(-1, cosAz))) / RAD;
    azimuth = hourAngle > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  // How high the sun gets today, at solar noon.
  const noonAltitude = 90 - Math.abs(lat - decl / RAD);
  return { altitude, azimuth, noonAltitude };
}

// The frame for this sun. The frames were drawn at one place on one day, so matching the sky
// point for point goes wrong elsewhere: a winter sunrise in the south-east is nearer, in angle,
// to their mid-morning frame. Instead: frames on the same side of the sky (rising or setting),
// the one whose altitude is nearest. Daytime altitudes are scaled so today's noon meets the
// highest frame, so the noon frame shows at noon in winter too.
export function frameFor(solar, sun) {
  const rising = sun.azimuth < 180;
  const side = solar.filter(s => (s.z < 180) === rising);
  const pool = side.length ? side : solar;
  const top = Math.max(...solar.map(s => s.a));
  const a = sun.altitude > 0 && top > 0 ? sun.altitude * (top / Math.max(5, sun.noonAltitude)) : sun.altitude;
  let best = pool[0];
  for (const s of pool) if (Math.abs(s.a - a) < Math.abs(best.a - a)) best = s;
  return best.i;
}

// Where the router is, roughly, until it can say so itself: the longitude of this browser's
// standard time zone (15° an hour) and a mid-northern latitude. Off by a few degrees, the sun
// rises a few minutes early or late, which the frames are too far apart to show.
export function guessLocation(date = new Date()) {
  const year = date.getFullYear();
  const standard = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset());
  return { lat: 35, lon: (-standard / 60) * 15 };
}

// A rough name for the part of the day, from the sun's altitude and which side of the sky it is on.
export function phaseOf(sun) {
  const rising = sun.azimuth < 180;
  if (sun.altitude < -6) return 'night';
  if (sun.altitude < 6) return rising ? 'dawn' : 'dusk';
  if (sun.altitude < 25) return rising ? 'morning' : 'evening';
  return 'day';
}
