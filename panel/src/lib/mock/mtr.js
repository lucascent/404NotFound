import { mtrNumber, mtrTarget } from '../mtr.js';
import { ipaddr } from '../validate.js';

function sampleReport([family, , cycles, maxHops, , names, target]) {
  const v6 = family === '6';
  const loopback = target === 'localhost' || target === '127.0.0.1' || target === '::1';
  const localAddress = v6 ? '::1' : '127.0.0.1';
  const literal = ipaddr(target.split('%')[0]);
  const destination = literal ? target : loopback ? localAddress : v6 ? '2001:db8::80' : '203.0.113.80';
  const hosts = loopback ? [localAddress] :
    [v6 ? '2001:db8:1::1' : '192.168.1.1', '???', v6 ? '2001:db8:2::1' : '198.51.100.1', destination];
  const labels = loopback ? ['localhost'] : ['gateway.lan', '', 'transit.example.net', literal ? '' : target];
  const hubs = hosts.slice(0, Number(maxHops)).map((addr, i) => {
    const replied = addr !== '???';
    const base = loopback ? 0.1 : [1.2, 0, 8.5, 12.3][i];
    return {
      count: i + 1, host: names === '1' && labels[i] ? labels[i] + ' (' + addr + ')' : addr,
      'Loss%': replied ? 0 : 100, Snt: Number(cycles),
      Last: base, Avg: base, Best: replied ? base * 0.9 : 0, Wrst: replied ? base * 1.1 : 0, StDev: replied ? base * 0.05 : 0,
    };
  });
  return JSON.stringify({ report: { mtr: { src: 'OpenWrt', dst: target, tests: Number(cycles) }, hubs } }, null, 2);
}

export function mtrSimulator(seconds, installed) {
  let state = 'idle', finishesAt, report;
  return ([verb, ...args]) => {
    const ok = stdout => ({ code: 0, stdout: stdout + '\n', stderr: '' });
    const fail = stderr => ({ code: 1, stdout: '', stderr });
    if (state === 'running' && seconds() >= finishesAt) state = 'done 0\n' + report;
    if (verb === 'mtr-status' && args.length === 0) return ok(installed() ? state : 'missing');
    if (verb === 'mtr-stop' && args.length === 0) {
      if (state === 'running') state = 'done 143';
      return ok('');
    }
    if (!installed()) return fail('mtr-json unavailable');
    if (verb !== 'mtr-start' || args.length !== 7) return fail('Invalid arguments');
    if (state === 'running') return fail('此操作仍在运行。');
    const [family, protocol, rounds, hops, port, reverse, target] = args;
    if (!mtrTarget(target, family) || !['icmp', 'tcp', 'udp'].includes(protocol) ||
        !mtrNumber(rounds, 30) || !mtrNumber(hops, 64) || !['0', '1'].includes(reverse) ||
        [rounds, hops, port].some(value => value !== String(Number(value))) ||
        (port !== '0' && (protocol === 'icmp' || !mtrNumber(port, 65535)))) return fail('Invalid MTR parameters');
    report = sampleReport(args);
    finishesAt = seconds() + Math.min(Number(rounds), 5);
    state = 'running';
    return ok('started');
  };
}
