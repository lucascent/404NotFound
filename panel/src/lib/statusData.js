import { tr } from '../i18n/language.js';
import { call } from './ubus.js';
import { exec, execOk, readFile } from './fs.js';
export const lines = (text) =>
  String(text || '')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
export const indexRows = (rows) => rows.map((r, id) => ({ ...r, id }));
const hex4 = (s) =>
  (s.match(/../g) || [])
    .reverse()
    .map((n) => parseInt(n, 16))
    .join('.');
const hex6 = (s) => new URL('http://[' + s.match(/.{4}/g).join(':') + ']/').hostname.slice(1, -1);
export async function routes(tab, json) {
  const six = ['ipv6', 'neighbors'].includes(tab),
    neighbors = ['arp', 'neighbors'].includes(tab);
  if (json) {
    const args = [
      '-j',
      six ? '-6' : '-4',
      ...(neighbors ? ['neigh', 'show'] : ['route', 'show', 'table', 'all']),
    ];
    const result = await exec('/sbin/ip', args);
    if (result.code === 0 && /^\s*\[/.test(result.stdout)) return indexRows(JSON.parse(result.stdout));
    if (
      result.code !== 0 &&
      !/invalid|unknown|unrecognized|usage:|not supported|not found/i.test(result.stderr || '')
    )
      throw new Error(result.stderr || '无法读取路由信息。');
  }
  if (tab === 'neighbors')
    return indexRows(
      lines(await execOk('/sbin/ip', ['-6', 'neigh', 'show'])).map((line) => {
        const parts = line.split(/\s+/);
        return {
          dst: parts[0],
          dev: parts[parts.indexOf('dev') + 1],
          lladdr: parts.includes('lladdr') ? parts[parts.indexOf('lladdr') + 1] : null,
          state: parts.at(-1),
        };
      }),
    );
  const input = lines(
    await readFile('/proc/net/' + (tab === 'arp' ? 'arp' : six ? 'ipv6_route' : 'route')),
  );
  if (tab === 'arp')
    return indexRows(
      input.slice(1).map((l) => {
        const [dst, , flags, lladdr, , dev] = l.split(/\s+/);
        return { dst, dev, lladdr, state: +flags ? '已解析' : '未解析' };
      }),
    );
  if (six)
    return indexRows(
      input.map((l) => {
        const [dst, prefix, , , gateway, metric, , , , dev] = l.split(/\s+/);
        return {
          dst: hex6(dst) + '/' + parseInt(prefix, 16),
          gateway: hex6(gateway),
          metric: parseInt(metric, 16),
          dev,
        };
      }),
    );
  return indexRows(
    input.slice(1).map((l) => {
      const [dev, dst, gateway, , , , metric, mask] = l.split(/\s+/);
      return {
        dev,
        dst: hex4(dst) + '/' + parseInt(mask, 16).toString(2).replaceAll('0', '').length,
        gateway: hex4(gateway),
        metric,
      };
    }),
  );
}
export async function readLogs(kernel) {
  if (!kernel) {
    try {
      const result = await call('log', 'read', { lines: 1000, stream: false, oneshot: true });
      if (Array.isArray(result.log))
        return result.log.map((l) => ({
          time: l.time, text: l.msg,
          level: Number(l.priority) & 7,
        }));
    } catch (error) {
      if (![3, 4, 6, 7, 9].includes(error.code)) throw error;
    }
  }
  const data = await execOk(kernel ? '/bin/dmesg' : '/sbin/logread', kernel ? ['-r'] : ['-l', '1000']);
  const levels = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];
  return lines(data).map((text) => {
    const pri = /^<(\d+)>/.exec(text);
    const level = pri ? Number(pri[1]) & 7 : levels.findIndex((l) => text.includes('.' + l));
    return { text, level: level < 0 ? null : level };
  });
}
export async function processList() {
  const list = lines(await execOk('/usr/bin/top', ['-bn1']));
  const i = list.findIndex((l) => /\bPID\b/.test(l) && /\bCOMMAND\b/.test(l));
  if (i < 0) throw new Error('无法识别进程列表。');
  const head = list[i].trim().split(/\s+/),
    command = head.indexOf('COMMAND');
  return list
    .slice(i + 1)
    .map((l) => l.trim().split(/\s+/))
    .filter((a) => /^[1-9]\d*$/.test(a[0]))
    .map((a) => ({
      id: +a[head.indexOf('PID')],
      user: a[head.indexOf('USER')],
      command: a.slice(command).join(' '),
      cpu: parseFloat(a[head.indexOf('%CPU')]) || 0,
      mem: parseFloat(a[head.includes('%MEM') ? head.indexOf('%MEM') : head.indexOf('%VSZ')]) || 0,
    }))
    .sort((a, b) => b.cpu - a.cpu);
}
export function connections(input) {
  return indexRows(
    lines(input)
      .map((line) => {
        const pairs = [...line.matchAll(/\b(src|dst|sport|dport|bytes)=([^\s]+)/g)];
        const first = (k) => pairs.find((m) => m[1] === k)?.[2];
        const protocol = line.match(/(?:^|\s)(tcp|udp|icmpv6|icmp|sctp|gre|esp|unknown)\s/i)?.[1] || '其他';
        const endpoint = (ip, port) =>
          !port ? ip : (ip?.includes(':') ? '[' + ip + ']' : ip) + ':' + port;
        return {
          protocol,
          src: endpoint(first('src'), first('sport')),
          dst: endpoint(first('dst'), first('dport')),
          bytes: pairs.filter((m) => m[1] === 'bytes').reduce((n, m) => n + Number(m[2]), 0),
        };
      })
      .filter((r) => r.src),
  ).sort((a, b) => b.bytes - a.bytes);
}
export async function radioList() {
  const { devices } = await call('iwinfo', 'devices');
  return Promise.all(
    (devices || []).map(async (device) => ({ device, ...(await call('iwinfo', 'info', { device })) })),
  );
}
export const bandName = (info) =>
  info.frequency >= 5925 ? '6 GHz' : info.frequency >= 4900 ? '5 GHz' : '2.4 GHz';
export const secureName = (s) =>
  s?.enabled
    ? [...(s.wpa || []).map((n) => 'WPA' + n), ...(s.authentication || [])].join(' / ') || tr('已加密')
    : tr('开放');
export function v4leases(text) {
  return indexRows(
    lines(text).map((line) => {
      const [expires, mac, ip, name, clientid] = line.split(/\s+/);
      return { mac, ip, name: name === '*' ? '' : name, expires: Number(expires), clientid };
    }),
  );
}
export async function leaseData(ipv6 = true) {
  const v4 = await readFile('/tmp/dhcp.leases').then(v4leases, (e) => {
    if (e.code === 4) return [];
    throw e;
  });
  let v6 = [];
  if (ipv6) {
    try {
      const { device } = await call('dhcp', 'ipv6leases');
      v6 = Object.values(device || {}).flatMap((d) =>
        (d.leases || []).map((l) => ({
          name: l.hostname,
          duid: l.duid,
          ip: (l.ip6addrs || l.ip6addr || []).map((a) => a.address ?? a).join(' '),
          valid: l.valid,
          hostid: l.hostid,
        })),
      );
    } catch (e) {
      if (![3, 4].includes(e.code)) throw e;
      v6 = lines(
        await readFile('/tmp/hosts/odhcpd').catch((err) => {
          if (err.code === 4) return '';
          throw err;
        }),
      )
        .filter((l) => !l.startsWith('#'))
        .map((l) => {
          const [ip, name] = l.split(/\s+/);
          return { ip, name };
        });
    }
  }
  return { v4, v6: indexRows(v6) };
}
