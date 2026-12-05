import { statisticsTarget } from '../validate.js';

const spans = { '2h': 7200, '1d': 86400, '7d': 604800, '30d': 2592000 };
const columns = { bandwidth: ['rx', 'tx'], cpu: ['value'], memory: ['value'], load: ['shortterm', 'midterm', 'longterm'], latency: ['value'], loss: ['value'] };
const interfaces = ['br-lan', 'eth1'];

// Reproducible samples belong only to the development router.
export function statisticsSimulator(now) {
  let revision = 1, enabled = true, storage = 'disk', targets = ['gateway.lan'];
  const start = Math.floor(now() / 1000);
  const history = { disk: [{ start: start - spans['30d'], end: Infinity, targets }], ram: [] };
  return (method, args = {}) => {
    const sessions = history[storage];
    const present = Math.floor(now() / 1000);
    if (method === 'status') return {
      installed: true, revision: String(revision), writable: true, running: enabled, enabled,
      storage, targets: [...targets], probes: [...new Set([...targets, ...sessions.flatMap(s => s.targets)])],
      interfaces: sessions.length ? [...interfaces] : [], wan: 'eth1',
      directory: storage === 'disk' ? '/srv/collectd/rrd' : '/tmp/rrd',
    };
    if (method === 'configure') {
      if (String(revision) !== args.revision) return { error: 'changed' };
      if (typeof args.enabled !== 'boolean' || !Object.hasOwn(history, args.storage) ||
        !Array.isArray(args.targets) || args.targets.length > 8 || !args.targets.every(statisticsTarget))
        return { error: 'invalid' };
      if (enabled && sessions.length) sessions.at(-1).end = present;
      enabled = args.enabled;
      storage = args.storage;
      targets = [...new Set(args.targets)];
      if (enabled) history[storage].push({ start: present, end: Infinity, targets });
      revision++;
      return {};
    }
    if (method !== 'series' || !Object.hasOwn(spans, args.period) || !Object.hasOwn(columns, args.metric))
      return { error: 'invalid' };
    const probe = ['latency', 'loss'].includes(args.metric);
    if ((args.metric === 'bandwidth' || probe) && !/^[\w.:@-]{1,253}$/.test(args.source || ''))
      return { error: 'invalid' };
    if ((args.metric === 'bandwidth' && !interfaces.includes(args.source)) ||
      (probe && !sessions.some(s => s.targets.includes(args.source)))) return { rows: [], columns: [] };
    const step = Math.floor(spans[args.period] / 120), end = Math.floor(present / step) * step;
    const fields = columns[args.metric];
    const rows = Array.from({ length: 120 }, (_, i) => {
      const t = end - (119 - i) * step;
      if (!sessions.some(s => s.start <= t && t <= s.end && (!probe || s.targets.includes(args.source))))
        return [t, ...fields.map(() => null)];
      const f = (Math.sin(t / 3600) + 1) / 2;
      const values = { bandwidth: [3e6 + f * 8e6, 4e5 + f * 4e6], cpu: [12 + f * 18],
        memory: [6e8 + f * 4e7], load: [f * 2, f + 0.15, 0.68], latency: [6 + f * 3], loss: [0] };
      return [t, ...values[args.metric]];
    });
    return { rows, columns: fields };
  };
}
