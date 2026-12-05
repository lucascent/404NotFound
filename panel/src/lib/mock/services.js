import { formatMessage } from '../../i18n/language.js';
import { networkOperations, sampleCapture } from './networkPlugins.js';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { operationById } from '../serviceOperations.js';
import { filesFor, serviceFiles } from '../serviceFiles.js';

const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
const error = (stderr) => ({ code: 1, stdout: '', stderr });
export function serviceSimulator({ files, blobs, configs, services, catalog }) {
  const jobs = new Map(),
    documents = new Map(),
    modes = {},
    prefs = {};
  for (const [pkg, entries] of Object.entries(serviceFiles))
    for (const entry of entries) documents.set(entry[0], { pkg, entry });
  for (const [path, value] of [
    ['/etc/qosify/00-defaults.conf', '# Default latency classes\ntcp:22 +CS4\nudp:53 CS5\n'],
    ['/etc/netifyd.conf', '[netifyd]\nenable_sink = no\n[socket]\n'],
    ['/etc/banip/banip.allowlist', '# Allowed addresses\n192.168.1.0/24\n'],
    ['/etc/banip/banip.blocklist', ''],
    ['/etc/banip/banip.custom.feeds', '{}\n'],
  ])
    files.set(path, value);
  const hash = (path) =>
    files.has(path) ? createHash('sha256').update(files.get(path)).digest('hex') : 'missing';
  function assets([verb, id, expected, leaf]) {
    if (['inputs', 'prepare'].includes(verb))
      return ok(
        [...blobs.keys()]
          .filter((x) => x.startsWith('/tmp/openwrt-panel-input/' + id + '/'))
          .map((x) => x.split('/').at(-1))
          .join('\n'),
      );
    if (verb === 'eve')
      return ok(blobs.get('/tmp/openwrt-panel-jobs/' + id + '/output/eve.json')?.toString() || '');
    if (verb === 'outputs')
      return ok(
        [...blobs.keys()]
          .filter((x) => x.startsWith('/tmp/openwrt-panel-jobs/' + id + '/output/'))
          .map((x) => x.split('/').at(-1))
          .join('\n'),
      );
    for (const row of configs['internet-detector'].filter((r) => r['.type'] === 'instance'))
      for (const entry of filesFor('internet-detector', row['.name']))
        documents.set(entry[0], { pkg: 'internet-detector', entry });
    for (const row of configs.ddns.filter((r) => r['.type'] === 'service'))
      for (const entry of filesFor('ddns-scripts', row['.name']))
        documents.set(entry[0], { pkg: 'ddns-scripts', entry });
    const doc = documents.get(id);
    if (!doc) return error('未知文件');
    const path = doc.entry[2];
    if (verb === 'info') return ok(hash(path));
    if (verb === 'save' && expected === hash(path)) {
      const upload = '/tmp/openwrt-panel-input/' + doc.pkg + '/' + leaf;
      if (!blobs.has(upload)) return error('缺少上传文件');
      files.set(path, blobs.get(upload).toString());
      blobs.delete(upload);
      return ok(hash(path));
    }
    return error('设备文件已变化，请重新读取。');
  }
  const networkOutput = networkOperations(configs,services,blobs);
  function output(op, v) {
    const networkResult = networkOutput(op.id,v);
    if (networkResult !== null) return networkResult;
    if (op.id === 'ts-status')
      return '100.64.0.1  ' + (prefs.hostname || 'openwrt') + '  linux\n100.64.0.2  laptop  macOS\n';
    if (op.id === 'ts-set') {
      Object.assign(prefs, v);
      return 'Node preferences updated.';
    }
    if (op.id === 'ts-netcheck') return 'UDP: true\nIPv4: yes\nIPv6: yes';
    if (op.id === 'ts-address') return '100.64.0.1';
    if (op.id === 'wol-send')
      return v.mac.map((m) => 'Sending magic packet to ' + v.dest + ':' + v.port + ' with ' + m).join('\n');
    if (op.id === 'iperf-client')
      return (
        'Connecting to host ' +
        v.host +
        ', port ' +
        (v.port || 5201) +
        '\n[SUM] 0.00-' +
        (v.duration || 10) +
        '.00 sec  926 Mbits/sec  receiver'
      );
    if (op.id === 'iperf-server') return 'Server listening on ' + (v.port || 5201);
    if (op.id === 'flent-run') return v.test + ' → ' + v.hosts.join(', ') + '\nLatency avg 8.24 ms';
    if (op.id === 'flent-tests-all') return operationById['flent-run'].fields[0].choices.join('\n');
    if (op.id === 'p0f-ifaces') return 'br-lan\nwan';
    if (op.id === 'p0f-live') return 'Listening on ' + v.interface + '\n';
    if (op.id.startsWith('wg-'))
      return (
        configs.network
          .filter((r) => r.proto === 'wireguard')
          .map((r) => r['.name'])
          .join('\n') || 'No active tunnels.'
      );
    if (op.id.endsWith('-native') && ['frpc', 'frps'].includes(op.package)) {
      if (!files.has('/etc/openwrt-panel/' + op.package + '.json')) throw Error('请先保存原生配置');
      modes[op.package] = true;
    }
    if (op.id.endsWith('-uci')) modes[op.package] = false;
    if (op.program.endsWith('frp-config')) return modes[op.package] ? '原生 JSON 配置' : 'OpenWrt UCI 配置';
    if (op.id === 'ban-search') return v.ip + ' · No matching address set';
    if (op.id === 'detector-inet')
      return JSON.stringify({
        instances: configs['internet-detector']
          .filter((r) => r['.type'] === 'instance')
          .map((r) => ({ name: r['.name'], inet: 0 })),
      });
    return (
      'Simulated device · ' +
      formatMessage('en', op.title) +
      '\n' +
      (op.fields
        .filter((f) => f.type !== 'password' && v[f.key] != null)
        .map((f) => formatMessage('en', f.title) + ' = ' + v[f.key])
        .join('\n') || 'Operation complete')
    );
  }
  function exec([verb, id, encoded]) {
    const op = operationById[id];
    if (!op) return error('未知操作');
    const job = jobs.get(id);
    if (verb === 'stop') {
      if (job) {
        job.until = 0;
        job.code = 143;
      }
      return ok();
    }
    if (verb === 'status' || verb === 'result') {
      if (!job) return ok('idle\n');
      return ok((Date.now() < job.until ? 'running' : 'done ' + job.code) + '\n' + job.text);
    }
    if (verb !== (op.write ? 'run' : 'show')) return error('无权限');
    if (!catalog.some((p) => p.name === op.package && p.installed) && op.package !== 'p0f')
      return error('插件未安装');
    if (job && job.until > Date.now()) return error('操作仍在运行');
    try {
      const v = JSON.parse(Buffer.from(encoded, 'base64').toString());
      if (op.fields.some((f) => f.required && !v[f.key]?.length)) return error('缺少必填参数');
      const text = output(op, v);
      blobs.set('/tmp/openwrt-panel-jobs/' + (op.write ? '' : 'ro-') + id + '/log', Buffer.from(text));
      jobs.set(id, {
        until: ['iperf-server', 'p0f-live', 'suri-live'].includes(id) ? Infinity : Date.now() + 250,
        text,
        code: 0,
      });
      if (op.artifact) {
        const file = op.artifact === 'flent' ? 'test.flent.gz' : op.artifact;
        blobs.set(
          '/tmp/openwrt-panel-jobs/' + id + '/output/' + file,
          file === 'capture.pcap' ? sampleCapture() : file.endsWith('.gz')
            ? gzipSync(JSON.stringify({ x_values: [0, 1, 2], results: { 'Ping (ms)': [8.12, 8.24, 8.3] } }))
            : Buffer.from(
                JSON.stringify({
                  timestamp: new Date().toISOString(),
                  event_type: 'flow',
                  src_ip: '192.168.1.10',
                  dest_ip: '192.168.1.1',
                  proto: 'UDP',
                }),
              ),
        );
      }
      return ok('started');
    } catch (e) {
      return error(e.message);
    }
  }
  function frpMode(name, action) {
    if (!['frpc', 'frps'].includes(name)) return error('invalid service');
    if (action !== 'status') {
      if (!['native','uci'].includes(action)) return error('invalid mode');
      try { output(operationById[name + '-' + action], {}); }
      catch (failure) { return error(failure.message); }
    }
    return ok(modes[name] ? '原生 JSON 配置' : 'OpenWrt UCI 配置');
  }
  return { assets, exec, frpMode };
}
