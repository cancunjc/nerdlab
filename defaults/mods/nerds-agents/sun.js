// NERDLAB: when the sun rises and sets on a given day, so the office's sky follows the season instead of fixed hours.
// The place is the computer's own: Quintana Roo, the Windows zone this copy runs in (change LAT/LON to move it).
const LAT = 21.16, LON = -86.85;
const RAD = Math.PI / 180;

// Sunrise and sunset in local hours (0-24) for `date`'s day, from NOAA's simplified solar equations.
export function sunTimes(date) {
  const start = new Date(date.getFullYear(), 0, 1);
  const n = Math.floor((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - start) / 86400000) + 1;
  const g = (2 * Math.PI / 365) * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(90.833 * RAD) / (Math.cos(LAT * RAD) * Math.cos(decl)) - Math.tan(LAT * RAD) * Math.tan(decl);
  const ha = Math.acos(Math.max(-1, Math.min(1, cosHa))) / RAD;
  const local = (utcMin) => (((utcMin - date.getTimezoneOffset()) / 60) % 24 + 24) % 24;
  return { rise: local(720 - 4 * (LON + ha) - eq), set: local(720 - 4 * (LON - ha) - eq) };
}
