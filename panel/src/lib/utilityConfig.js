import { field } from './formSchema.js';
import { ipaddr } from './validate.js';
import { shareIssues } from './samba.js';
import { tr } from '../i18n/language.js';
import sourceProviders from '../data/doh-providers.json' with { type: 'json' };

const val = (key, title, datatype, more) => field(key, title, 'Value', { datatype, ...more });
const flag = (key, title, initial = '0', more) => field(key, title, 'Flag', { default: initial, ...more });
const select = (key, title, choices, initial, more) =>
  field(key, title, 'ListValue', { choices, default: initial, ...more });
const list = (key, title, datatype, more) => field(key, title, 'DynamicList', { datatype, ...more });
const ping = [{ mode: 'ping_reboot' }, { mode: 'restart_iface' }, { mode: 'run_script' }];
const reboot = [{ mode: 'ping_reboot' }, { mode: 'periodic_reboot' }];
const durationHint = '可用秒、分、时、天，例如 30s、5m、6h、7d。';
const yesNo = (key, title, initial) => flag(key, title, initial, { enabled: 'yes', disabled: 'no' });
const table = (type, title, cols, defs, defaults, extra) => ({
  type,
  title,
  cols,
  defs,
  defaults,
  table: true,
  nameRequired: false,
  ...extra,
});
export const diskCommand = ['-n', '-J', '-do', 'NAME,TRAN,ROTA,RM,VENDOR,MODEL'];
const providers = sourceProviders.map((p) => ({ ...p, id: p.title }));
export const dohProviders = providers;
const custom = 'custom';
export function recognizeResolver(url = '') {
  const exact = providers.find((p) => p.template === url);
  if (exact && !exact.params?.option) return [exact.id, ''];
  for (const p of providers) {
    const [prefix, suffix] = p.template.split('{option}');
    if (suffix === undefined) {
      if (url === prefix) return [p.id, ''];
      continue;
    }
    if (!url.startsWith(prefix) || !url.endsWith(suffix) || url.length < prefix.length + suffix.length)
      continue;
    const variant = url.slice(prefix.length, url.length - suffix.length);
    if (p.params?.option?.options && !p.params.option.options.some((o) => o.value === variant)) continue;
    return [p.id, variant];
  }
  return [custom, ''];
}
export function prepareResolver(row) {
  const [provider, variant] = recognizeResolver(row.resolver_url);
  return { ...row, $provider: provider, $variant: variant };
}
export function changeResolver(row, key, value) {
  if (value === '1' && (key === 'force_http1' || key === 'force_http3'))
    return { ...row, [key]: value, [key === 'force_http1' ? 'force_http3' : 'force_http1']: '' };
  if (key !== '$provider' && key !== '$variant') return { ...row, [key]: value };
  const provider = key === '$provider' ? value : row.$provider;
  const p = providers.find((item) => item.id === provider);
  if (!p) return { ...row, $provider: custom, $variant: '' };
  const variant = key === '$provider' ? (p.params?.option?.default ?? '') : value;
  return {
    ...row,
    $provider: provider,
    $variant: variant,
    resolver_url: p.template.replace('{option}', () => variant),
    ...(key === '$provider' ? { bootstrap_dns: p.bootstrap_dns || '' } : {}),
  };
}
export function resolverErrors(row) {
  const errors = {};
  const param = providers.find((p) => p.id === row.$provider)?.params?.option;
  if (param?.options && !param.options.some((o) => o.value === row.$variant))
    errors.$variant = tr('选择有效的服务商参数。');
  try {
    const url = new URL(row.resolver_url);
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password ||
      /[\s{}]/.test(row.resolver_url)
    )
      throw Error();
  } catch {
    errors[row.$provider && row.$provider !== custom ? '$variant' : 'resolver_url'] =
      tr('填写有效的 HTTPS 地址。');
  }
  if (row.bootstrap_dns && row.bootstrap_dns.split(',').some((ip) => !ipaddr(ip.trim())))
    errors.bootstrap_dns = tr('填写有效的 DNS 地址。');
  return errors;
}
export function utilityErrors(config, draft, base) {
  const errors = {};
  const rows = draft[config] || [];
  for (const row of rows) {
    const id = row['.name'],
      before = base?.[config]?.find((r) => r['.name'] === id);
    if (JSON.stringify(before) === JSON.stringify(row)) continue;
    let issues = {};
    if (config === 'ksmbd' && row['.type'] === 'share')
      issues = shareIssues(
        row,
        rows.filter((r) => r['.type'] === 'share'),
      );
    if (config === 'watchcat') issues = watchErrors(row);
    if (config === 'https-dns-proxy') {
      if (row['.type'] === 'https-dns-proxy') issues = resolverErrors(prepareResolver(row));
      else {
        const instances = String(row.dnsmasq_config_update || '')
          .trim()
          .split(/\s+/);
        if (instances.length > 1 && instances.some((i) => i === '*' || i === '-'))
          issues.dnsmasq_config_update = tr('全部或关闭须单独选择。');
      }
      if (row.force_http1 === '1' && row.force_http3 === '1')
        issues.force_http1 = tr('HTTP/1 和 HTTP/3 只能强制启用一种。');
    }
    for (const [key, value] of Object.entries(issues)) errors[[config, id, key].join('/')] = value;
  }
  return errors;
}
const durationSeconds = (s) => {
  const m = /^(\d+)([smhd]?)$/.exec(s || '');
  return m ? Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2]] || 1) : NaN;
};
function watchErrors(row) {
  const errors = {};
  for (const key of [
    'period',
    ...(row.mode !== 'periodic_reboot' ? ['pingperiod'] : []),
    ...(reboot.some((v) => v.mode === row.mode) ? ['forcedelay'] : []),
  ]) {
    if (row[key] && !(durationSeconds(row[key]) >= (key === 'forcedelay' ? 0 : 1)))
      errors[key] = tr(durationHint);
  }
  if (row.mode === 'run_script' && !row.script?.startsWith('/')) errors.script = tr('填写脚本的绝对路径。');
  return errors;
}
export function shareErrors(row) {
  const errors = shareIssues(row, []);
  for (const key of ['create_mask', 'dir_mask', 'force_create_mode', 'force_directory_mode'])
    if (row[key] && !/^[0-7]{3,4}$/.test(row[key])) errors[key] = tr('使用三位或四位八进制权限。');
  return errors;
}
const family = [
  ['auto', '双栈自动选择'],
  ['ipv4', '仅 IPv4'],
  ['ipv6', '仅 IPv6'],
];
function dohFields(global) {
  return [
    select('force_ip_family', '解析地址族', family, global ? 'auto' : ''),
    select('force_http1', 'HTTP/1', [['1', '强制 HTTP/1']], ''),
    select('force_http3', 'HTTP/3', [['1', '强制 HTTP/3']], '', { depends: [{ force_http1: '' }, { force_http3: '1' }] }),
    select('verbosity', '日志详细程度', [
      ['0', '致命错误'],
      ['1', '错误'],
      ['2', '警告'],
      ['3', '信息'],
      ['4', '调试'],
    ]),
    val('listen_addr', '监听地址', 'ipaddr(1)', { placeholder: '127.0.0.1' }),
    val('source_addr', '出站源地址', 'ipaddr(1)'),
    val('user', '运行用户'),
    val('group', '运行组'),
    val('logfile', '日志文件路径'),
    val('polling_interval', '轮询间隔（秒）', 'range(5,3600)'),
    val('proxy_server', '代理服务器'),
    val('ca_certs_file', 'CA 证书文件'),
    ...[
      ['conn_loss_time', '连接丢失时间'],
      ['log_limit', '日志大小限制'],
      ['max_idle_time', '最大空闲时间'],
      ['statistic_interval', '统计间隔'],
      ['tcp_client_limit', 'TCP 客户端上限'],
    ].map(([k, t]) => val(k, t, 'uinteger')),
  ];
}
const dohInstance = [
  select('$provider', '解析服务商', [[custom, '自定义'], ...providers.map((p) => [p.id, p.title])], custom),
  field('$variant', '服务商参数', 'ListValue', {
    depends: providers.filter((p) => p.params?.option).map((p) => ({ $provider: p.id })),
  }),
  val('resolver_url', 'DoH 解析地址', undefined, { rmempty: false, depends: [{ $provider: custom }] }),
  val('bootstrap_dns', '引导 DNS 地址', undefined, { hint: '多个地址用英文逗号分隔。' }),
  val('listen_port', '监听端口', 'port'),
  val('dscp_codepoint', 'DSCP 标记', 'range(0,63)'),
  ...dohFields(false),
];

export const utilitySettings = {
  'hd-idle': [
    table(
      'hd-idle',
      '磁盘休眠规则',
      [
        ['disk', '磁盘'],
        ['idle_time_interval', '空闲时间'],
        ['idle_time_unit', '单位'],
      ],
      [
        flag('enabled', '启用规则'),
        field('disk', '磁盘', 'ListValue', { rmempty: false }),
        val('idle_time_interval', '空闲时间', 'uinteger', { rmempty: false, default: '10' }),
        select(
          'idle_time_unit',
          '时间单位',
          [
            ['seconds', '秒'],
            ['minutes', '分钟'],
            ['hours', '小时'],
            ['days', '天'],
          ],
          'minutes',
        ),
      ],
      { enabled: '0', idle_time_interval: '10', idle_time_unit: 'minutes' },
      { ordered: true, enabled: 'enabled' },
    ),
  ],
  watchcat: [
    table(
      'watchcat',
      '监控规则',
      [
        ['mode', '工作模式'],
        ['period', '周期'],
        ['pinghosts', '目标主机'],
      ],
      [
        select(
          'mode',
          '工作模式',
          [
            ['ping_reboot', '探测失败时重启'],
            ['periodic_reboot', '定时重启'],
            ['restart_iface', '重启接口'],
            ['run_script', '执行脚本'],
          ],
          'ping_reboot',
          { rmempty: false },
        ),
        val('period', '周期', undefined, { hint: durationHint, default: '6h', rmempty: false }),
        val('script', '脚本路径', undefined, {
          depends: [{ mode: 'run_script' }],
          default: '/etc/watchcat.user.sh',
          placeholder: '/etc/watchcat.user.sh',
        }),
        list('pinghosts', '探测主机', 'host', { depends: ping }),
        select('addressfamily', '探测地址族', [['any', '自动'], 'ipv4', 'ipv6'], 'any', { depends: ping }),
        val('pingperiod', '探测间隔', undefined, { depends: ping, hint: durationHint, default: '30s' }),
        select(
          'pingsize',
          '探测包大小',
          [
            ['small', '1 B'],
            ['windows', '32 B'],
            ['standard', '56 B'],
            ['big', '248 B'],
            ['huge', '1492 B'],
            ['jumbo', '9000 B'],
          ],
          'standard',
          { depends: ping },
        ),
        val('forcedelay', '强制重启延迟', undefined, { depends: reboot, hint: durationHint, default: '1m' }),
        field('interface', '监控设备', 'DeviceSelect', { depends: ping }),
        field('mmifacename', 'ModemManager 接口', 'NetworkSelect', { depends: [{ mode: 'restart_iface' }] }),
        flag('unlockbands', '解锁调制解调器频段', '0', { depends: [{ mode: 'restart_iface' }] }),
        flag('reset_failure_timer', '恢复后重新计时', '0', {
          depends: [{ mode: 'restart_iface' }, { mode: 'run_script' }],
        }),
      ],
      {
        mode: 'ping_reboot',
        period: '6h',
        pingperiod: '30s',
        forcedelay: '1m',
        pinghosts: ['8.8.8.8', '1.1.1.1'],
      },
      {
        validate: watchErrors,
        transform: (row, k, v) => ({
          ...row,
          [k]: v,
          ...(k === 'mode' && v === 'run_script' && !row.script ? { script: '/etc/watchcat.user.sh' } : {}),
        }),
      },
    ),
  ],
  cloudflared: [
    {
      type: 'cloudflared',
      name: 'config',
      title: '隧道设置',
      defs: [
        flag('enabled', '启用隧道'),
        val('token', '隧道令牌', undefined, { password: true }),
        val('config', '本地配置文件', undefined, { placeholder: '/etc/cloudflared/config.yml' }),
        val('origincert', '账户证书路径', undefined, { placeholder: '/etc/cloudflared/cert.pem' }),
        list('interfaces', '接口上线时重连'),
        select('region', '边缘区域', ['us']),
        select('protocol', '隧道协议', ['auto', 'quic', 'http2'], 'auto'),
        val('edge_bind_address', '边缘连接源地址', 'ipaddr(1)'),
        select('edge_ip_version', '边缘地址族', ['auto', '4', '6']),
        val('grace_period', '优雅退出时间'),
        val('retries', '重试次数', 'uinteger'),
        val('tag', '隧道标签'),
        val('metrics', '指标监听地址'),
        select('loglevel', '日志级别', ['fatal', 'error', 'warn', 'info', 'debug'], 'info'),
        val('logfile', '日志文件路径', undefined, { placeholder: '/var/log/cloudflared.log' }),
      ],
    },
  ],
  'ksmbd-server': [
    {
      type: 'globals',
      title: '共享服务设置',
      defs: [
        field('interface', '监听网络', 'NetworkSelect', { multiple: true, separator: ' ' }),
        val('workgroup', '工作组'),
        val('description', '服务器描述'),
        flag('allow_guest_ipc', '允许访客访问 IPC$'),
        flag('allow_legacy_protocols', '允许旧版 SMB 协议'),
      ],
    },
    table(
      'share',
      '共享目录',
      [
        ['name', '名称'],
        ['path', '目录'],
        ['users', '允许用户'],
      ],
      [
        val('name', '共享名称', undefined, { rmempty: false }),
        val('path', '目录路径', undefined, { rmempty: false }),
        val('comment', '备注'),
        yesNo('browseable', '允许浏览', 'yes'),
        yesNo('read_only', '只读', 'no'),
        flag('force_root', '强制使用 root 身份'),
        val('users', '允许用户'),
        yesNo('guest_ok', '允许访客', 'yes'),
        yesNo('inherit_owner', '继承所有者', 'no'),
        yesNo('hide_dot_files', '隐藏点文件', 'yes'),
        val('create_mask', '文件创建掩码'),
        val('dir_mask', '目录创建掩码'),
        val('read_list', '只读用户'),
        val('write_list', '可写用户'),
        val('veto_files', '禁止访问的文件'),
        val('force_create_mode', '强制文件权限'),
        val('force_directory_mode', '强制目录权限'),
      ],
      { browseable: 'yes', read_only: 'no', guest_ok: 'yes', create_mask: '0666', dir_mask: '0777' },
      { validate: shareErrors },
    ),
  ],
  'https-dns-proxy': [
    {
      type: 'main',
      name: 'config',
      title: '代理全局设置',
      defs: [
        field('dnsmasq_config_update', '联动的 dnsmasq 实例', 'MultiValue', {
          separator: ' ',
          hint: '* 表示全部，- 表示关闭，也可以选择多个实例。',
        }),
        flag('force_dns', '强制客户端使用路由器 DNS', '1'),
        list('force_dns_port', '拦截的 DNS 端口', 'port', { depends: [{ force_dns: '1' }] }),
        list('force_dns_src_interface', '拦截来源接口', undefined, { depends: [{ force_dns: '1' }] }),
        flag('notrack_dns', '跳过本地 DNS 连接跟踪', '1'),
        flag('canary_domains_icloud', '阻止 iCloud 私密转送', '1', { depends: [{ force_dns: '1' }] }),
        flag('canary_domains_mozilla', '阻止 Firefox 自动启用 DoH', '1', { depends: [{ force_dns: '1' }] }),
        flag('procd_trigger_wan6', '随 WAN6 重连'),
        val('heartbeat_domain', '心跳域名'),
        val('heartbeat_sleep_timeout', '心跳启动延迟（秒）', 'uinteger'),
        val('heartbeat_wait_timeout', '心跳响应超时（秒）', 'uinteger'),
        ...dohFields(true).map((f) => ({ ...f, tab: 'advanced' })),
      ],
    },
    table(
      'https-dns-proxy',
      '解析实例',
      [
        ['resolver_url', 'DoH 解析地址'],
        ['listen_addr', '监听地址'],
        ['listen_port', '监听端口'],
      ],
      dohInstance,
      {},
      {
        ordered: true,
        prepare: prepareResolver,
        transform: changeResolver,
        validate: resolverErrors,
      },
    ),
  ],
};
