export const uinteger = (value) => /^\d+$/.test(value) && Number.isSafeInteger(Number(value));
export const port = (value) => uinteger(value) && Number(value) <= 65535;
export const ip4addr = (value) =>
  /^\d{1,3}(\.\d{1,3}){3}$/.test(value) && value.split('.').every((part) => Number(part) <= 255);
export function ip6addr(value) {
  if (!value.includes(':') || !/^[\da-f:.]+$/i.test(value)) return false;
  try {
    return new URL('http://[' + value + ']').hostname.startsWith('[');
  } catch {
    return false;
  }
}
export const ipaddr = (value) => ip4addr(value) || ip6addr(value);
export const hostname = (value) =>
  value.length <= 253 &&
  (/^[a-z\d_]+$/i.test(value) || (/^[a-z\d_][a-z\d_.-]*[a-z\d]\.?$/i.test(value) && /[^\d.]/.test(value)));
export const host = (value) => hostname(value) || ipaddr(value);
export function statisticsTarget(value) {
  if (typeof value !== 'string' || !value || value.length > 253) return false;
  if (ipaddr(value)) return true;
  if (/^[\d.]+$/.test(value)) return false;
  return value.replace(/\.$/, '').split('.').every(label =>
    /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label));
}
export const macaddr = (value) => /^([\da-f]{2}:){5}[\da-f]{2}$/i.test(value);
export const uciname = (value) => /^[a-z\d_]+$/i.test(value);
export const cidr = (value) => {
  const [address, bits, ...rest] = value.split('/');
  return (
    !rest.length && uinteger(bits) && (ip4addr(address) ? +bits <= 32 : ip6addr(address) && +bits <= 128)
  );
};

export function listener(value) {
  const m = /^(?:\[([\da-f:.]+)\]:|([\d.]+):)?(\d+)$/i.exec(String(value));
  if (!m || !port(m[3]) || Number(m[3]) < 1 || (m[1] && !ip6addr(m[1])) || (m[2] && !ip4addr(m[2])))
    return null;
  return { host: m[1] ? '[' + m[1] + ']' : m[2] || '', port: Number(m[3]) };
}
export function managementEndpoint(row, origin) {
  const lists = ['listen_http', 'listen_https'].map((key) =>
    []
      .concat(row[key] || [])
      .filter(Boolean)
      .map(listener),
  );
  if (!lists.flat().length || lists.some((a) => a.some((v) => !v))) return '';
  const current = new URL(origin),
    tls =
      row.redirect_https === '1' || !lists[0].length || (current.protocol === 'https:' && lists[1].length);
  const target = lists[tls ? 1 : 0];
  const name = (b) => (['', '0.0.0.0', '[::]'].includes(b.host) ? current.hostname : b.host);
  const dest = target.find((b) => name(b) === current.hostname) || target[0];
  if (!dest) return '';
  return new URL((tls ? 'https' : 'http') + '://' + name(dest) + ':' + dest.port + '/').href;
}
