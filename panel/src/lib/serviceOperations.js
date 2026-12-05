// Each entry describes one native operation. The same catalogue is compiled into the router allowlist.
import flentTests from '../data/flent-tests.json' with { type: 'json' };
const f = (key, title, flag, type = 'text', more = {}) => ({ key, title, flag, type, ...more });
const required = { required: true };
const host = (title, flag = '', key = 'host') => f(key, title, flag, 'host', required);
const number = (key, title, flag, min, max, initial) => f(key, title, flag, 'number', { min, max, initial });
const port = (flag, initial, key = 'port', title = '端口') => number(key, title, flag, 1, 65535, initial);
const toggle = (key, title, flag) => f(key, title, flag, 'switch');
const select = (key, title, flag, choices, more) => f(key, title, flag, 'choice', { choices, ...more });
const file = (key, title, flag, more) => f(key, title, flag, 'file', more);
const iface = (flag, required = false) => f('interface', '网络接口', flag, 'device', { required });
const token = (key, title, flag, more) => f(key, title, flag, 'word', more);
const name = (key, title, flag, more) => f(key, title, flag, 'name', more);
const opt = (key, title, flag) => select(key, title, flag, ['true', 'false'], { join: true });
const operations = [];
function plugin(packageName, program) {
  return (id, title, args = [], fields = [], extra = {}) =>
    operations.push({ id, package: packageName, title, program, args, fields, ...extra });
}
const ip = plugin('iperf3', 'iperf3');
const ipCommon = [
  port('--port', 5201),
  f('bind', '绑定地址', '--bind', 'host'),
  iface('--bind-dev'),
  select('family', '地址族', '', ['--version4', '--version6'], { labels: ['IPv4', 'IPv6'], literal: true }),
  number('interval', '报告间隔（秒）', '--interval', 0, 3600),
  select('format', '报告单位', '--format', ['k', 'm', 'g', 't', 'K', 'M', 'G', 'T']),
  toggle('verbose', '详细报告', '--verbose'),
  toggle('json', '输出 JSON', '--json'),
  toggle('stream', '逐行 JSON', '--json-stream'),
  toggle('full', '完整 JSON 流', '--json-stream-full-output'),
  toggle('timestamps', '记录时间戳', '--timestamps'),
  toggle('flush', '实时刷新输出', '--forceflush'),
  f('affinity', 'CPU 亲和性', '--affinity', 'pair'),
  number('recvTimeout', '接收超时（毫秒）', '--rcv-timeout', 1, 3600000),
  number('sendTimeout', '发送超时（毫秒）', '--snd-timeout', 1, 3600000),
  f('keepalive', '控制连接保活', '--cntl-ka', 'word'),
];
ip(
  'iperf-client',
  '客户端测速',
  [],
  [
    host('测试服务器', '--client'),
    select('protocol', '传输协议', '', ['--udp', '--sctp'], {
      literal: true,
      empty: 'TCP',
      labels: ['UDP', 'SCTP'],
    }),
    ...ipCommon,
    number('duration', '时长（秒）', '--time', 1, 86400),
    number('parallel', '并行流数', '--parallel', 1, 128),
    toggle('reverse', '反向传输', '--reverse'),
    toggle('bidir', '双向同时传输', '--bidir'),
    token('bitrate', '目标速率（如 100M）', '--bitrate'),
    token('bytes', '按总字节数结束', '--bytes'),
    number('blocks', '按数据块数量结束', '--blockcount', 1, 2147483647),
    token('length', '数据块大小', '--length'),
    token('window', '套接字缓冲区', '--window'),
    port('--cport', null, 'cport', '客户端端口'),
    number('mss', 'TCP 最大报文段', '--set-mss', 1, 65535),
    toggle('nodelay', '禁用 Nagle 算法', '--no-delay'),
    token('dscp', 'DSCP', '--dscp'),
    token('tos', '服务类型', '--tos'),
    number('flow', 'IPv6 流标签', '--flowlabel', 0, 1048575),
    toggle('zero', '零复制传输', '--zerocopy'),
    number('omit', '预热时间（秒）', '--omit', 0, 3600),
    toggle('repeating', '重复数据载荷', '--repeating-payload'),
    toggle('serverResult', '读取服务端结果', '--get-server-output'),
    toggle('udp64', '64 位 UDP 计数', '--udp-counters-64bit'),
    toggle('noFrag', '禁止 IPv4 分片', '--dont-fragment'),
    toggle('noPace', '关闭套接字调速', '--no-fq-socket-pacing'),
    toggle('skipRx', '跳过接收复制', '--skip-rx-copy'),
    token('fq', '套接字调速', '--fq-rate'),
    number('pace', '调速间隔（微秒）', '--pacing-timer', 1, 10000000),
    number('connect', '连接超时（毫秒）', '--connect-timeout', 1, 600000),
    token('congestion', '拥塞控制算法', '--congestion'),
    number('nstreams', 'SCTP 流数', '--nstreams', 1, 65535),
    f('xbind', 'SCTP 附加绑定地址', '--xbind', 'host'),
    f('title', '报告标题', '--title'),
    f('extra', '报告附加信息', '--extra-data'),
    file('payload', '测试载荷文件', '--file'),
    token('user', '认证用户名', '--username'),
    file('pub', 'RSA 公钥', '--rsa-public-key-path'),
    f('password', '认证密码', '', 'password', { env: 'IPERF3_PASSWORD' }),
    toggle('padding', 'PKCS#1 填充', '--use-pkcs1-padding'),
  ],
  { write: true },
);
ip(
  'iperf-server',
  '启动测速服务端',
  ['--server'],
  [
    ...ipCommon,
    toggle('oneoff', '完成一次测试后停止', '--one-off'),
    token('limit', '服务端速率上限', '--server-bitrate-limit'),
    number('maxDuration', '单次测试最长秒数', '--server-max-duration', 0, 86400),
    number('idle', '空闲超时（秒）', '--idle-timeout', 0, 86400),
    file('key', 'RSA 私钥', '--rsa-private-key-path'),
    file('users', '认证用户文件', '--authorized-users-path'),
    number('skew', '认证时钟容差', '--time-skew-threshold', 0, 86400),
    toggle('padding', 'PKCS#1 填充', '--use-pkcs1-padding'),
  ],
  { write: true },
);
ip('iperf-version', '检查版本与编译能力', ['--version']);
const fl = plugin('flent', 'flent');
fl(
  'flent-run',
  '运行测试',
  [],
  [
    select('test', '测试项目', '', flentTests, { required: true, initial: 'ping', pos: true }),
    f('hosts', '测试主机', '-H', 'host', { repeat: true, required: true }),
    number('length', '时长（秒）', '-l', 1, 86400, 10),
    f('step', '采样间隔（秒）', '--step-size', 'decimal'),
    number('delay', '启动延迟（秒）', '--delay', 0, 3600),
    f('title', '结果标题', '--title-extra'),
    f('note', '备注', '--note'),
    select('format', '结果格式', '--format', ['summary', 'stats', 'csv', 'org_table', 'metadata'], {
      initial: 'summary',
    }),
    select('family', '地址族', '', ['-4', '-6'], { literal: true, labels: ['IPv4', 'IPv6'] }),
    f('local', '本地绑定', '--local-bind', 'host', { repeat: true }),
    number('socket', '套接字超时（秒）', '--socket-timeout', 1, 86400),
    f('size', '发送大小', '--send-size', 'word'),
    toggle('swap', '交换上下行', '--swap-up-down'),
    toggle('stats', '采集套接字统计', '--socket-stats'),
    toggle('metadata', '扩展元数据', '--extended-metadata'),
    number('controlPort', 'Netperf 控制端口', '--netperf-control-port', 1, 65535),
    f('control', '控制主机', '--control-host', 'host'),
    f('localControl', '控制连接绑定', '--control-local-bind', 'host'),
    f('params', '测试参数（名称=值）', '--test-parameter', 'parameter', { repeat: true }),
  ],
  { write: true, artifact: 'flent', args: ['-D', '@output'] },
);
plugin('flent', '/usr/libexec/openwrt-panel-flent-batch')(
  'flent-batch',
  '运行一组测试',
  [],
  [
    host('测试主机'),
    f('length', '每项时长（秒）', '', 'number', {
      min: 1,
      max: 3600,
      initial: 10,
      required: true,
      pos: true,
    }),
    f('repeats', '重复次数', '', 'number', { min: 1, max: 100, initial: 1, required: true, pos: true }),
    select('tests', '测试项目', '', flentTests, { repeat: true, required: true, pos: true }),
  ],
  { write: true, artifact: 'flent' },
);
fl(
  'flent-results',
  '分析已保存的测试结果',
  [],
  [
    file('input', 'Flent 结果文件', '--input', required),
    select('format', '结果格式', '--format', ['summary', 'stats', 'csv', 'org_table', 'metadata'], {
      initial: 'summary',
    }),
  ],
);
fl(
  'flent-plots',
  '查看测试支持的图表',
  ['--list-plots'],
  [select('test', '测试项目', '', flentTests, { pos: true, initial: 'rrul' })],
);
fl('flent-tests-all', '查看测试目录', ['--list-tests']);
const wol = plugin('wakeonlan', 'wakeonlan');
wol(
  'wol-send',
  '发送唤醒包',
  [],
  [
    f('dest', '广播地址或主机', '-i', 'host', { initial: '255.255.255.255' }),
    port('-p', 9),
    f('mac', '设备 MAC 地址', '', 'mac', { repeat: true, pos: true, required: true }),
  ],
  { write: true },
);
wol('wol-file', '导入设备清单并唤醒', [], [file('list', '含 MAC、目的地址和端口的清单', '-f', required)], {
  write: true,
});
wol('wol-version', '查看版本', ['-v']);
const ts = plugin('tailscale', 'tailscale');
ts(
  'ts-status',
  '设备与连接状态',
  ['status'],
  [toggle('json', '结构化输出', '--json'), toggle('active', '仅活动连接', '--active')],
);
ts(
  'ts-address',
  '节点地址',
  ['ip'],
  [
    select('family', '地址族', '', ['-4', '-6'], { literal: true, labels: ['IPv4', 'IPv6'] }),
    f('peer', '节点名称或地址', '', 'host', { pos: true }),
  ],
);
ts('ts-netcheck', '检查网络与中继延迟', ['netcheck']);
ts(
  'ts-login',
  '登录专网',
  ['login'],
  [
    f('server', '控制服务器', '--login-server', 'url'),
    f('hostname', '设备名称', '--hostname', 'host'),
    f('key', '节点授权密钥', '--auth-key', 'password'),
  ],
  { write: true, authLink: true },
);
ts('ts-up', '连接专网', ['up'], [], { write: true, authLink: true });
ts('ts-down', '断开连接', ['down'], [], { write: true, confirm: '将断开此节点的专网连接。' });
ts('ts-logout', '注销当前节点', ['logout'], [], {
  write: true,
  confirm: '此节点将退出当前专网，需要重新登录。',
});
ts(
  'ts-set',
  '节点、路由与访问设置',
  ['set'],
  [
    f('hostname', '节点名称', '--hostname', 'host'),
    opt('dns', '接受专网 DNS', '--accept-dns'),
    opt('accept', '接受子网路由', '--accept-routes'),
    f('routes', '发布的网段（逗号分隔）', '--advertise-routes', 'routes', { clear: true }),
    opt('advertise', '充当出口节点', '--advertise-exit-node'),
    f('exit', '使用的出口节点', '--exit-node', 'host', { clear: true }),
    opt('lan', '使用出口时允许局域网', '--exit-node-allow-lan-access'),
    opt('ssh', 'Tailscale SSH', '--ssh'),
    opt('shields', '阻止传入连接', '--shields-up'),
    opt('snat', '对子网路由执行 SNAT', '--snat-subnet-routes'),
    opt('stateful', '有状态过滤', '--stateful-filtering'),
    select('netfilter', 'Netfilter 模式', '--netfilter-mode', ['on', 'off', 'nodivert']),
    opt('web', '节点管理界面', '--webclient'),
    opt('update', '自动更新', '--auto-update'),
  ],
  { write: true },
);
ts(
  'ts-ping',
  '检测节点连通性',
  ['ping'],
  [
    number('count', '次数', '-c', 1, 100, 3),
    toggle('icmp', '使用 ICMP', '--icmp'),
    toggle('tsmp', '使用 TSMP', '--tsmp'),
    host('节点地址'),
  ],
);
ts('ts-whois', '查询节点身份', ['whois'], [host('节点地址')]);
ts('ts-dns', 'DNS 状态', ['dns', 'status']);
ts(
  'ts-query',
  '解析域名',
  ['dns', 'query'],
  [
    host('域名'),
    select('record', '记录类型', '', ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'PTR'], { pos: true }),
  ],
);
ts('ts-exits', '列出出口节点', ['exit-node', 'list']);
ts('ts-switch-list', '列出账户配置', ['switch', '--list']);
ts(
  'ts-switch',
  '切换账户',
  ['switch'],
  [f('account', '账户或配置名称', '', 'word', { required: true, pos: true })],
  { write: true, confirm: '当前节点将切换到所选账户。' },
);
for (const cmd of ['serve', 'funnel']) {
  const title = cmd === 'serve' ? '专网服务' : '公网 Funnel';
  ts('ts-' + cmd + '-status', title + '状态', [cmd, 'status']);
  ts(
    'ts-' + cmd,
    title + '映射',
    [cmd, '--bg'],
    [
      port('--https', null, 'https', 'HTTPS 端口'),
      ...(cmd === 'serve' ? [port('--http', null, 'http', 'HTTP 端口')] : []),
      port('--tcp', null, 'tcp', 'TCP 转发端口'),
      port('--tls-terminated-tcp', null, 'tls', 'TLS 终结端口'),
      f('path', '访问路径', '--set-path', 'webpath'),
      f('target', '本地 HTTP 地址或端口', '', 'localtarget', { pos: true, required: true }),
    ],
    { write: true, confirm: cmd === 'funnel' ? '所选本地服务将可通过 Funnel 从互联网访问。' : undefined },
  );
  ts('ts-' + cmd + '-reset', '清除' + title + '映射', [cmd, 'reset'], [], {
    write: true,
    confirm: '将清除此组服务映射。',
  });
}
const wg = plugin('wireguard-tools', 'wg');
wg(
  'wg-show',
  '查看隧道和对端',
  ['show'],
  [
    f('iface', '隧道接口', '', 'device', { pos: true, required: true, initial: 'all' }),
    select(
      'field',
      '查看内容',
      '',
      [
        'public-key',
        'listen-port',
        'fwmark',
        'peers',
        'preshared-keys',
        'endpoints',
        'allowed-ips',
        'latest-handshakes',
        'persistent-keepalive',
        'transfer',
        'protocol-version',
      ],
      { pos: true },
    ),
  ],
  { write: true },
);
wg('wg-interfaces', '列出活动隧道', ['show', 'interfaces']);
const ni = plugin('netifyd', 'netifyd');
for (const [id, title, flag] of [
  ['status', '采集状态', '--status'],
  ['apps', '应用目录', '--dump-apps'],
  ['protocols', '协议目录', '--dump-protocols'],
  ['categories', '分类目录', '--dump-categories'],
  ['risks', '风险分类', '--dump-risks'],
  ['all', '完整签名目录', '--dump-all'],
  ['version', '版本与编译能力', '--version'],
])
  ni('netify-' + id, title, [flag]);
ni('netify-lookup', '查询地址匹配的应用', [], [host('IP 地址', '--lookup-ip')]);
ni('netify-category', '查看某一分类', [], [token('category', '分类标识', '--dump-category', required)]);
ni(
  'netify-flows',
  '实时查看接口流量',
  ['-d', '-v'],
  [
    iface('-I', true),
    f('filter', '捕获过滤条件', '-F'),
    number('interval', '统计周期（秒）', '-i', 1, 3600),
    toggle('noct', '不读取连接追踪', '-t'),
    toggle('nolink', '不读取 Netlink', '-l'),
  ],
  { write: true },
);
ni(
  'netify-pcap',
  '识别抓包中的应用',
  ['-d', '-v'],
  [
    file('capture', 'PCAP 文件', '-I', { required: true, prefix: 'pcap0,' }),
    toggle('delay', '按包间隔回放', '-r'),
    f('filter', '捕获过滤条件', '-F'),
  ],
  { write: true },
);
ni('netify-uuid', '代理标识', ['-u', 'agent']);
ni('netify-uuidgen', '生成代理标识', ['--uuidgen']);
const id = plugin('internet-detector', 'internet-detector');
id('detector-status', '检测进程状态', ['-S']);
id('detector-inet', '各实例联网结果', ['-I']);
id('detector-poll', '运行一次界面检测', ['-U'], [], { write: true });
const ban = plugin('banip', '/etc/init.d/banip');
for (const [id, title, args] of [
  ['report', '集合统计', ['report', 'json']],
  ['actual', '防火墙与监控状态', ['actual']],
  ['generate', '重新生成报告', ['report', 'gen']],
  ['mail', '发送统计邮件', ['report', 'mail']],
])
  ban('ban-' + id, title, args, [], { write: ['generate', 'mail'].includes(id) });
ban(
  'ban-search',
  '检查 IP 所属集合',
  ['search'],
  [f('ip', 'IP 地址', '', 'ip', { pos: true, required: true })],
);
ban(
  'ban-content',
  '查看集合成员',
  ['content'],
  [
    name('set', '集合名称', '', { pos: true, required: true }),
    select('hits', '只看有命中的条目', '', ['true', 'false'], { pos: true, initial: 'false' }),
  ],
);
const dd = plugin('ddns-scripts', '/usr/lib/ddns/dynamic_dns_updater.sh');
for (const [id, title, args] of [
  ['test', '检查记录（试运行）', ['-d', '-v', '2']],
  ['update', '立即更新记录', ['-v', '2']],
])
  dd('ddns-' + id, title, args, [name('section', '记录名称', '-S', required)], { write: true });
const qs = plugin('qosify', '/bin/ubus');
for (const [method, title] of [
  ['status', '整形状态'],
  ['dump', '分类映射'],
  ['get_stats', '分类计数'],
  ['reload', '重新加载规则'],
  ['check_devices', '重新检查设备'],
])
  qs('qos-' + method, title, ['call', 'qosify', method], [], {
    write: ['reload', 'check_devices'].includes(method),
  });
const mapping = [
  token('dscp', 'DSCP 类别', ''),
  number('timeout', '有效秒数', '', 0, 2147483647),
  ...['ipv4', 'ipv6', 'tcp_port', 'udp_port', 'dns'].map((k, i) =>
    f(k, ['IPv4 地址', 'IPv6 地址', 'TCP 端口范围', 'UDP 端口范围', '域名匹配'][i], '', 'text', {
      repeat: true,
    }),
  ),
];
for (const [method, title] of [
  ['add', '添加动态分类'],
  ['remove', '移除动态分类'],
])
  qs('qos-' + method, title, ['call', 'qosify', method], mapping, { json: true, write: true });
qs(
  'qos-dns',
  '登记 DNS 解析结果',
  ['call', 'qosify', 'add_dns_host'],
  [
    f('name', '域名', '', 'host', required),
    select('type', '类型', '', ['A', 'AAAA', 'CNAME'], { required: true, initial: 'A' }),
    f('address', '解析结果', '', 'host', required),
    number('ttl', '有效秒数', '', 0, 2147483647),
  ],
  { json: true, write: true },
);
const p = plugin('p0f', 'p0f');
p('p0f-ifaces', '可监听的接口', ['-L']);
const pf = [
  file('fingerprints', '指纹数据库', '-f'),
  toggle('promiscuous', '混杂模式', '-p'),
  f('age', '连接、主机缓存时长', '-t', 'pair'),
  f('limits', '连接、主机数量上限', '-m', 'pair'),
  name('user', '降权运行用户', '-u'),
  number('clients', 'API 客户端上限', '-S', 1, 65535),
  toggle('api', '启用本地查询套接字', '-s'),
  f('filter', '抓包过滤条件', '', 'text', { pos: true }),
];
pf.find((f) => f.key === 'api').fixedValue = '@socket';
p('p0f-live', '被动监听本地接口', [], [iface('-i', true), ...pf], { write: true });
p(
  'p0f-pcap',
  '分析已保存的抓包',
  [],
  [
    file('capture', 'PCAP 文件', '-r', required),
    ...pf.filter((f) => !['promiscuous', 'api', 'clients'].includes(f.key)),
  ],
  { write: true },
);
const sur = plugin('suricata', 'suricata');
for (const [key, title, flag] of [
  ['build', '编译能力', '--build-info'],
  ['modes', '运行模式', '--list-runmodes'],
  ['protocols', '应用层协议', '--list-app-layer-protos'],
  ['keywords', '规则关键词', '--list-keywords=all'],
  ['decoders', '应用层检测钩子', '--list-app-layer-hooks'],
  ['config', '有效配置', '--dump-config'],
])
  sur('suri-' + key, title, [flag]);
const engine = [
  file('config', '使用上传的 YAML 配置', '-c'),
  file('rules', '附加检测规则', '-s'),
  file('exclusive', '仅加载此规则文件', '-S'),
  select('mode', '处理模式', '--runmode', ['workers', 'autofp', 'single']),
  toggle('verbose', '详细输出', '-v'),
  toggle('strict', '规则出错即停止', '--init-errors-fatal'),
];
sur('suri-check', '校验引擎配置和规则', ['-T'], engine, { write: true });
sur(
  'suri-pcap',
  '离线分析 PCAP',
  ['-l', '@output'],
  [file('capture', 'PCAP 文件', '-r', required), ...engine],
  { write: true, artifact: 'eve.json' },
);
sur('suri-live', '在本地接口运行检测', ['-l', '@output'], [iface('-i', true), ...engine], {
  write: true,
  artifact: 'eve.json',
});
sur(
  'suri-nfq',
  '内联检测（NFQUEUE）',
  ['-l', '@output'],
  [number('queue', '已配置的队列号', '-q', 0, 65535, 0), ...engine],
  { write: true, artifact: 'eve.json', confirm: '引擎将处理已被设备防火墙送入该队列的流量。' },
);
sur(
  'suri-afpacket',
  'AF_PACKET 接口检测',
  ['-l', '@output'],
  [f('interface', '网络接口', '--af-packet', 'device', { required: true, join: true }), ...engine],
  { write: true, artifact: 'eve.json' },
);
const signatureUpdate = plugin('suricata', 'suricata-update');
for (const [id, title, args] of [
  ['sources', '查看规则来源', ['list-sources']],
  ['enabled', '已启用的规则来源', ['list-enabled-sources']],
  ['refresh', '刷新来源索引', ['update-sources']],
  ['fetch', '下载并更新规则', []],
  ['enable', '启用规则源', ['enable-source']],
  ['disable', '停用规则源', ['disable-source']],
])
  signatureUpdate(
    'suri-rules-' + id,
    title,
    args,
    ['enable', 'disable'].includes(id)
      ? [token('source', '来源（作者/规则集）', '', { required: true, pos: true })]
      : [],
    { write: !['sources', 'enabled'].includes(id) },
  );
const ctl = plugin('suricata', 'suricatasc');
for (const [method, title, change] of [
  ['uptime', '运行时长'],
  ['iface-list', '监控接口'],
  ['ruleset-stats', '规则集统计'],
  ['ruleset-reload-rules', '在线重载规则', true],
  ['dump-counters', '引擎计数器'],
  ['running-mode', '当前运行模式'],
  ['command-list', '可用控制命令'],
])
  ctl('suri-ctl-' + method, title, ['-c', method], [], { write: !!change });
const fr = plugin('frpc', 'frpc');
fr('frpc-status', '代理运行状态', ['status', '-c', '/var/etc/frpc.ini']);
fr('frpc-verify', '校验当前配置', ['verify', '-c', '/var/etc/frpc.ini']);
fr('frpc-reload', '热重载代理', ['reload', '-c', '/var/etc/frpc.ini'], [], { write: true });
plugin('frps', 'frps')('frps-verify', '校验服务端配置', ['verify', '-c', '/var/etc/frps.ini']);
for (const pkg of ['frpc', 'frps']) {
  const mode = plugin(pkg, '/usr/libexec/openwrt-panel-frp-config');
  mode(pkg + '-mode', '查看配置来源', [pkg, 'status']);
  mode(pkg + '-native', '启用已保存的原生 JSON 配置', [pkg, 'native'], [], {
    write: true,
    confirm: '将保留当前 UCI 配置，并让运行中的服务载入原生设置。',
  });
  mode(pkg + '-uci', '恢复原来的 UCI 配置', [pkg, 'uci'], [], {
    write: true,
    confirm: '将恢复启用原生配置前保存的 UCI 设置，运行中的服务会重新载入。',
  });
}
const lucky = plugin('lucky', '/usr/libexec/lucky-call');
lucky('lucky-info', '版本与模块信息', ['info']);
lucky('lucky-base', '管理端口与安全入口', ['base'], [], { write: true });
lucky(
  'lucky-port',
  '更改管理端口',
  ['set-port'],
  [f('port', '新端口', '', 'number', { min: 1, max: 65535, required: true, pos: true })],
  { write: true, confirm: '更改后请使用新端口连接控制台。' },
);
lucky(
  'lucky-path',
  '更改管理入口路径',
  ['set-safe-url'],
  [f('path', '新的安全入口', '', 'webpath', { required: true, pos: true })],
  { write: true },
);
lucky(
  'lucky-access',
  '设置互联网管理访问',
  ['set-internet'],
  [
    select('allowed', '允许互联网访问管理界面', '', ['false', 'true'], {
      initial: 'false',
      required: true,
      pos: true,
    }),
  ],
  { write: true, confirm: '这会改变 Lucky 管理界面允许的访问范围。' },
);
lucky('lucky-auth', '重置控制台登录', ['reset-auth'], [], {
  write: true,
  confirm: '将关闭公网管理并重置管理员凭据。请保存返回的新密码。',
});
const providers = plugin('ddns-scripts', '/usr/bin/ddns');
for (const [command, title, write] of [
  ['list-installed', '已安装的服务商'],
  ['list-available', '可用服务商'],
  ['update', '刷新服务商目录', true],
  ['install', '安装服务商', true],
  ['remove', '移除服务商', true],
])
  providers(
    'ddns-provider-' + command,
    title,
    ['service', command],
    ['install', 'remove'].includes(command)
      ? [f('provider', '服务商标识', '', 'provider', { pos: true, required: true })]
      : [],
    { write: !!write, confirm: command === 'remove' ? '移除后引用它的记录将无法更新。' : undefined },
  );
for (const [pkg, unit, key, title] of [
  ['banip', 'banip', 'events', '过滤服务日志'],
  ['banip', 'banip', 'firewall', '防火墙命中日志'],
  ['netifyd', 'netifyd', 'events', '采集器日志'],
  ['suricata', 'suricata', 'events', '最近的检测告警'],
  ['ddns-scripts', 'ddns', 'log', '查看记录日志'],
  ['internet-detector', 'internet-detector', 'modules', '检测已安装的扩展模块'],
])
  plugin(pkg, '/usr/libexec/openwrt-panel-service-data')(
    unit + '-' + key,
    title,
    [unit, key],
    key === 'log' ? [name('section', '记录名称', '', { pos: true, required: true })] : [],
  );
for (const [key, title, args] of [
  ['get', '读取当前节点设置', ['get', '--json', 'all']],
  ['services', '可访问的专网服务', ['service', 'list']],
  ['metrics', '运行指标', ['metrics', 'print']],
  ['policy', '系统策略', ['syspolicy', 'list']],
  ['drive', '已共享目录', ['drive', 'list']],
  ['connector', '应用连接器路由', ['appc-routes']],
  ['version', '版本信息', ['version']],
])
  ts('ts-' + key, title, args);
ts(
  'ts-drive-share',
  '发布共享目录',
  ['drive', 'share'],
  [
    name('name', '共享名称', '', { pos: true, required: true }),
    f('path', '已挂载的数据目录（/mnt 或 /srv）', '', 'sharedir', { pos: true, required: true }),
  ],
  { write: true, confirm: '所选数据目录将按专网访问策略共享。' },
);
ts(
  'ts-drive-unshare',
  '取消目录共享',
  ['drive', 'unshare'],
  [name('name', '共享名称', '', { pos: true, required: true })],
  { write: true, confirm: '专网中的设备将无法再访问此共享。' },
);
ts(
  'ts-drive-rename',
  '重命名共享',
  ['drive', 'rename'],
  [
    name('old', '原名称', '', { pos: true, required: true }),
    name('new', '新名称', '', { pos: true, required: true }),
  ],
  { write: true },
);
ts(
  'ts-cert',
  '签发节点 TLS 证书',
  ['cert', '--cert-file', 'node.crt', '--key-file', 'node.key'],
  [f('validity', '最小剩余有效期（如 72h）', '--min-validity', 'word'), host('节点完整域名')],
  { write: true, artifact: 'cert' },
);
ts('ts-bugreport', '生成诊断编号', ['bugreport'], [], {
  write: true,
  confirm: '此操作会向 Tailscale 提交诊断标记。',
});
const setPrefs = operations.find((op) => op.id === 'ts-set').fields;
setPrefs.push(
  opt('connector', '发布应用连接器', '--advertise-connector'),
  opt('posture', '报告设备安全状态', '--report-posture'),
  opt('checkUpdates', '检查更新', '--update-check'),
  f('nickname', '账户昵称', '--nickname'),
  name('operator', '本地操作用户', '--operator'),
  port('--relay-server-port', null, 'relay', '节点中继端口'),
  f('relayEndpoints', '节点中继地址', '--relay-server-static-endpoints', 'word'),
);
const networkTool = '/usr/libexec/openwrt-panel-network';
const zt = plugin('zerotier','zerotier-cli');
const networkId = f('network','网络 ID','','ztNetwork', {required:true,pos:true});
for (const [key,title,cmd] of [
  ['status','节点状态','info'],['networks','已加入的网络','listnetworks'],['peers','对端与物理路径','listpeers'],
  ['moons','Moon 根节点','listmoons'],['bonds','链路聚合','listbonds'],
]) zt('zt-'+key,title,['-j',cmd]);
zt('zt-get','查询网络属性',['get'],[networkId, f('property','属性（例如 ip4）','','name',{required:true,pos:true,initial:'ip4'})]);
zt('zt-join','立即加入网络',['join'],[networkId],{write:true});
zt('zt-leave','立即离开网络',['leave'],[networkId],{write:true,confirm:'将断开此虚拟网络。要保留重启后的改动，请同步修改持久加入的网络。'});
zt('zt-set','更改运行中的网络授权',['set'],[networkId,select('setting','网络授权','',
  ['allowManaged','allowGlobal','allowDefault','allowDNS'].flatMap(k=>[k+'=0',k+'=1']),{required:true,pos:true})],{write:true});
const moonId = f('moon','Moon 标识','','ztMoon',{required:true,pos:true});
zt('zt-orbit','添加 Moon 根节点',['orbit'],[moonId,f('seed','种子节点 ID','','ztPeer',{required:true,pos:true})],{write:true});
zt('zt-deorbit','移除 Moon 根节点',['deorbit'],[moonId],{write:true,confirm:'此节点将停止使用指定的 Moon。'});

const peerId = f('peer','对端节点 ID','','ztPeer',{required:true,pos:true});
zt('zt-bond-show','查看对端聚合链路',['-j','bond'],[peerId],{trailingArgs:['show']});
zt('zt-bond-rotate','切换对端聚合路径',['bond'],[peerId],{write:true,trailingArgs:['rotate']});
zt('zt-dump','导出节点诊断报告',['dump'],[],{write:true,artifact:'zerotier_dump.txt'});

const sqm = plugin('sqm-scripts',networkTool);
sqm('sqm-queues','查看活动整形队列',['queues']);
for (const [id,title,verb] of [['stats','接口队列统计','tc'],['log','接口调试日志','sqm-log'],['start','启动此接口整形','sqm-start'],['stop','停止此接口整形','sqm-stop']])
  sqm('sqm-'+id,title,[verb],[iface('',true)],{write:['start','stop'].includes(id)});
sqm('sqm-help','整形脚本说明',['sqm-help']);
const mw = plugin('mwan3','mwan3');
for (const [key,title] of [['status','多线状态'],['interfaces','接口跟踪状态'],['policies','当前生效的策略'],['connected','直连网络'],['rules','生效的分流规则']])
  mw('mwan-'+key,title,[key]);
mw('mwan-internal','内部路由诊断',['internal'],[select('family','地址族','',['ipv4','ipv6'],{initial:'ipv4',pos:true,required:true})]);
for (const [verb,title] of [['ifup','接入线路'],['ifdown','断开线路']])
  mw('mwan-'+verb,title,[verb],[name('interface','逻辑接口名称','',{required:true,pos:true})],{write:true,confirm:'此操作会改变所选线路的策略路由。'});
for (const [cmd,title] of [['gateway','检测线路网关'],['tracking','检测跟踪目标'],['routes','查看接口路由表'],['rules','查看接口策略规则']])
  plugin('mwan3',networkTool)('mwan-diag-'+cmd,title,['mwan-'+cmd],[name('interface','逻辑接口名称','',{required:true,pos:true})]);

const lldp = plugin('lldpd','lldpcli');
const ports = f('ports','端口（逗号分隔）','ports','portlist');
const detail = select('detail','显示内容','',['summary','details'],{pos:true,initial:'details'});
for (const [cmd,title] of [['neighbors','链路邻居'],['interfaces','本地端口']])
  lldp('lldp-'+cmd,title,['show',cmd],[ports,detail,select('hidden','显示隐藏端口','',['hidden'],{pos:true})]);
lldp('lldp-chassis','本地设备标识',['show','chassis'],[detail]);
lldp('lldp-config','生效的 LLDP 配置',['show','configuration']);
lldp('lldp-statistics','通告与接收计数',['show','statistics'],[ports]);
lldp('lldp-watch','观察邻居变化',['watch'],[ports,number('limit','事件数量','limit',1,999,10)],{write:true});
lldp('lldp-update','立即发送 LLDP 通告',['update'],[],{write:true});
lldp('lldp-version','查看编译能力',['-vv']);

const capture = plugin('tcpdump','tcpdump');
const bpf = f('filter','BPF 过滤表达式','','text',{pos:true});
const packetCount = number('count','最多包数','-c',1,1000000,100);
const packetDisplay = [
  select('verbose','解码详细程度','',['-q','-v','-vv','-vvv'],{literal:true}),
  select('payload','数据展示','',['-A','-x','-xx','-X','-XX'],{literal:true}),
  select('time','时间戳格式','',['-t','-tt','-ttt','-tttt','-ttttt'],{literal:true}),
  toggle('ether','显示链路层标头','-e'),toggle('seq','显示绝对 TCP 序号','-S'),
  toggle('rawlen','显示原始包长度','--lengths'),toggle('noChecksum','跳过校验和检查','-K'),
  toggle('packetNumber','显示包序号','-#'),
];
const captureOptions = [
  {...iface('-i',true),initial:'any'},packetCount,bpf,
  number('snaplen','每包截取字节数','-s',0,262144,0),
  select('direction','抓取方向','-Q',['in','out','inout']),toggle('noPromisc','关闭混杂模式','-p'),
  number('buffer','捕获缓冲区（KiB）','-B',1,16384),token('linktype','链路层类型','-y'),
  select('precision','时间戳精度','--time-stamp-precision',['micro','nano']),
  token('clock','时间戳来源','-j'),toggle('immediate','立即交付数据包','--immediate-mode'),
];
capture('tcp-capture','开始抓包并保存 PCAP',['-nn','-U','-l','--print','-w','.capture.part'],
  [...captureOptions,...packetDisplay],{write:true,endOptions:true,artifact:'capture.pcap'});
capture('tcp-read','解码上传的 PCAP',['-nn'],[file('capture','PCAP 文件','-r',required),packetCount,bpf,...packetDisplay],{write:true,endOptions:true});
capture('tcp-last','解码最近一次抓包',['-nn','-r','/tmp/openwrt-panel-jobs/tcp-capture/output/capture.pcap'],[packetCount,bpf,...packetDisplay],{write:true,endOptions:true});
capture('tcp-filter','检查 BPF 过滤器',['-d'],[iface('-i'),bpf],{endOptions:true});
capture('tcp-devices','列出抓包接口',['-D']);
capture('tcp-links','列出接口链路层类型',['-L'],[iface('-i',true)]);
capture('tcp-clocks','列出可用时间戳来源',['-J'],[iface('-i',true)]);
capture('tcp-version','tcpdump 与 libpcap 版本',['--version']);

export const serviceOperations = operations;
export const operationById = Object.fromEntries(operations.map((op) => [op.id, op]));
