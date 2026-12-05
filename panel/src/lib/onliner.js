export function onlineHosts(arp, leases, neighbors) {
  const hosts = new Map(),
    names = new Map();
  for (const line of leases.trim().split('\n')) {
    const [, mac, , name] = line.trim().split(/\s+/);
    if (mac && name !== '*') names.set(mac.toLowerCase(), name);
  }
  function add(mac, address, device) {
    const id = mac.toLowerCase();
    if (id === '00:00:00:00:00:00') return;
    const host = hosts.get(id) || { id, name: names.get(id) || '—', addresses: [], devices: [] };
    if (!host.addresses.includes(address)) host.addresses.push(address);
    if (!host.devices.includes(device)) host.devices.push(device);
    hosts.set(id, host);
  }
  for (const line of arp.trim().split('\n').slice(1)) {
    const [ip, , flag, mac, , dev] = line.trim().split(/\s+/);
    if (Number(flag) & 2 && mac && dev) add(mac, ip, dev);
  }
  for (const line of neighbors.trim().split('\n')) {
    const [ip, ...parts] = line.trim().split(/\s+/),
      index = parts.indexOf('lladdr'),
      dev = parts.indexOf('dev');
    if (
      index >= 0 &&
      dev >= 0 &&
      !/^fe[89ab]/i.test(ip) &&
      !parts.some((x) => ['FAILED', 'INCOMPLETE'].includes(x))
    )
      add(parts[index + 1], ip, parts[dev + 1]);
  }
  return [...hosts.values()];
}
const counters = ['conns', 'rx_bytes', 'rx_pkts', 'tx_bytes', 'tx_pkts'];
export function trafficSnapshot(raw) {
  const { columns, data } = raw;
  if (
    !Array.isArray(columns) ||
    !Array.isArray(data) ||
    [...counters, 'mac', 'ip', 'family', 'layer7'].some((k) => !columns.includes(k))
  )
    throw Error('nlbw: invalid columns');
  return data.map((cells) => Object.fromEntries(columns.map((key, i) => [key, cells[i]])));
}
export function summarizeTraffic(records, group, previous, seconds) {
  const groups = new Map();
  for (const row of records) {
    const mac = row.mac?.toLowerCase();
    const host = mac && mac !== '00:00:00:00:00:00' ? mac : row.ip;
    const id =
      group === 'protocols'
        ? row.layer7 || [row.proto, row.port].filter(Boolean).join('/') || '—'
        : group === 'ipv6'
          ? host + ' · IPv' + row.family
          : host;
    const sum = groups.get(id) || {
      id,
      host,
      records: [],
      conns: 0,
      rx_bytes: 0,
      rx_pkts: 0,
      tx_bytes: 0,
      tx_pkts: 0,
    };
    for (const k of counters) sum[k] += Number(row[k]) || 0;
    sum.records.push(row);
    groups.set(id, sum);
  }
  for (const [id, sum] of groups) {
    const last = previous?.get(id);
    if (last && seconds > 0 && sum.rx_bytes >= last.rx_bytes && sum.tx_bytes >= last.tx_bytes) {
      sum.down = (sum.rx_bytes - last.rx_bytes) / seconds;
      sum.up = (sum.tx_bytes - last.tx_bytes) / seconds;
    }
  }
  return groups;
}

export function trafficTotals(rows) {
  const totals = {
    rx_bytes: 0,
    tx_bytes: 0,
    conns: 0,
    rx6: 0,
    tx6: 0,
    hosts: 0,
    v4: 0,
    v6: 0,
    dual: 0,
    protocols: 0,
  };
  const hosts = new Map(),
    protocols = new Set();
  for (const row of rows)
    for (const r of row.records) {
      totals.rx_bytes += Number(r.rx_bytes);
      totals.tx_bytes += Number(r.tx_bytes);
      totals.conns += Number(r.conns);
      const host = r.mac && r.mac !== '00:00:00:00:00:00' ? r.mac : r.ip;
      const families = hosts.get(host) || new Set();
      families.add(Number(r.family));
      hosts.set(host, families);
      protocols.add(r.layer7 || r.proto + '/' + r.port);
      if (Number(r.family) === 6) {
        totals.rx6 += Number(r.rx_bytes);
        totals.tx6 += Number(r.tx_bytes);
      }
    }
  totals.hosts = hosts.size;
  totals.protocols = protocols.size;
  for (const family of hosts.values()) totals[family.size > 1 ? 'dual' : family.has(6) ? 'v6' : 'v4']++;
  return totals;
}
export function samplingSeconds(value) {
  const match = /^(\d+)([smhd]?)$/.exec(value || '30s');
  return match ? Math.max(1, Number(match[1]) * ({ m: 60, h: 3600, d: 86400 }[match[2]] || 1)) : 30;
}
// The upstream public registry is ordered by the start of the allocated prefix.
export function macVendor(registry, mac) {
  if (!/^([\da-f]{2}:){5}[\da-f]{2}$/i.test(mac)) return '';
  const address = parseInt(mac.replaceAll(':', ''), 16);
  let low = 0,
    high = registry.length / 3 - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2),
      base = parseInt(registry[mid * 3], 16);
    if (address < base) high = mid - 1;
    else if (address >= base + 2 ** (48 - registry[mid * 3 + 1])) low = mid + 1;
    else return registry[mid * 3 + 2];
  }
  return '';
}
