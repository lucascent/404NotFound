import { tr } from '../../i18n/language.js';
import { networkPluginSettings, mwanChoices, networkConfigErrors } from '../../lib/networkPluginConfig.js';
import { utilitySettings, diskCommand, dohProviders, utilityErrors } from '../../lib/utilityConfig.js';
import { field } from '../../lib/formSchema.js';
import { call } from '../../lib/ubus.js';
import { serviceAction } from '../../lib/serviceGuard.js';
import { useFeedback } from '../../ui/Feedback.jsx';
import { useUciForm } from '../../lib/useUciForm.js';
import { Loading, More, ReadError } from '../../ui/Fields.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { SectionTable } from '../ConfigEditor.jsx';
import { validateGroups } from '../network/Settings.jsx';
import { execOk } from '../../lib/fs.js';
import { useResource } from '../PageTools.jsx';
import imported from '../../data/service-options.json' with { type: 'json' };
import { useState } from 'react';
import { SingleGroup, ExtraSettings, sectionTitles } from './ServiceSections.jsx';
import { WebConsole } from './WebConsole.jsx';

const value = (key, title, datatype, more) => field(key, title, 'Value', { datatype, ...more });
const flag = (key, title, initial = false) => field(key, title, 'Flag', { default: initial });
const choice = (key, title, choices, initial) =>
  field(key, title, 'ListValue', { choices, default: initial });
const port = (key, title) => value(key, title, 'range(1,65535)');
const list = (key, title, datatype, more) => field(key, title, 'DynamicList', { datatype, ...more });
const secret = (key, title) => field(key, title, 'Value', { password: true });

const settings = {
  ...utilitySettings,
  ...networkPluginSettings,
  frpc: [
    {
      type: 'conf',
      name: 'common',
      title: '服务器连接',
      defs: [
        value('server_addr', '服务器地址', 'host'),
        port('server_port', '服务器端口'),
        secret('token', '认证令牌'),
      ],
    },
    {
      type: 'conf',
      table: true,
      title: '代理规则',
      nameLabel: '规则名称',
      filter: (r) => r['.name'] !== 'common',
      defaults: { type: 'tcp', local_ip: '127.0.0.1' },
      cols: [
        ['.name', '名称'],
        ['type', '协议'],
        ['local_ip', '本地地址'],
        ['local_port', '本地端口'],
      ],
      defs: [
        choice('type', '协议', ['tcp', 'udp', 'http', 'https', 'stcp', 'xtcp']),
        value('local_ip', '本地地址', 'host'),
        port('local_port', '本地端口'),
        port('remote_port', '远端端口'),
        value('custom_domains', '自定义域名'),
      ],
    },
  ],
  frps: [
    {
      type: 'conf',
      name: 'common',
      title: '监听设置',
      defs: [
        value('bind_addr', '监听地址', 'ipaddr'),
        port('bind_port', '监听端口'),
        secret('token', '认证令牌'),
        port('vhost_http_port', 'HTTP 虚拟主机端口'),
        port('vhost_https_port', 'HTTPS 虚拟主机端口'),
      ],
    },
  ],
  lucky: [
    {
      type: 'lucky',
      title: '运行设置',
      defs: [flag('enabled', '启用实例', true), flag('logger', '记录输出日志', true)],
    },
  ],
  tailscale: [
    {
      type: 'settings',
      name: 'settings',
      title: '连接设置',
      defs: [
        port('port', 'UDP 监听端口'),
        choice('fw_mode', '防火墙后端', ['nftables', 'iptables'], 'nftables'),
        flag('log_stdout', '记录标准输出', true),
        flag('log_stderr', '记录错误输出', true),
      ],
    },
  ],
  adguardhome: [
    {
      type: 'adguardhome',
      name: 'config',
      title: '运行设置',
      defs: [
        flag('verbose', '详细日志'),
        value('maxprocs', '最大并发线程数', 'uinteger', { hint: '填 0 时跟随 CPU 核心数。' }),
        value('memlimit', '内存软上限（MB）', 'uinteger', { hint: '填 0 时使用程序默认值。' }),
      ],
    },
  ],
  ttyd: [
    {
      type: 'ttyd',
      title: '终端设置',
      defs: [
        flag('enable', '启用实例', true),
        port('port', '监听端口'),
        value('interface', '监听接口'),
        flag('readonly', '只读终端'),
        value('max_clients', '最大客户端数', 'uinteger'),
      ],
    },
  ],
  netifyd: [
    {
      type: 'netifyd',
      title: '流量识别',
      defs: [
        flag('enabled', '启用识别'),
        flag('autoconfig', '自动选择接口', true),
        list('internal_if', '内部接口', undefined, { depends: [{ autoconfig: '0' }] }),
        list('external_if', '外部接口', undefined, { depends: [{ autoconfig: '0' }] }),
      ],
    },
  ],
  qosify: [
    {
      type: 'interface',
      title: '接口带宽',
      defs: [
        flag('disabled', '停用此接口'),
        value('name', '网络接口', 'uciname'),
        value('bandwidth_up', '上行带宽', undefined, { placeholder: '100mbit' }),
        value('bandwidth_down', '下行带宽', undefined, { placeholder: '100mbit' }),
        choice('mode', '流量分类模式', ['besteffort', 'diffserv3', 'diffserv4', 'diffserv8'], 'diffserv4'),
        flag('ingress', '入站整形', true),
        flag('egress', '出站整形', true),
      ],
    },
  ],
  banip: [
    {
      type: 'banip',
      name: 'global',
      title: '过滤设置',
      defs: [
        flag('ban_enabled', '启用地址过滤'),
        flag('ban_autodetect', '自动检测网络', true),
        flag('ban_debug', '调试日志'),
        field('ban_feed', '订阅列表名称', 'MultiValue'),
      ],
    },
  ],
  'ddns-scripts': [
    {
      type: 'service',
      title: '域名记录',
      table: true,
      nameLabel: '记录名称',
      cols: [
        ['.name', '名称'],
        ['service_name', '服务商'],
        ['domain', '更新域名'],
      ],
      defaults: { enabled: '0', interface: 'wan', ip_source: 'network', ip_network: 'wan', use_https: '1' },
      defs: [
        flag('enabled', '启用更新'),
        value('service_name', '服务商标识'),
        value('domain', '更新域名'),
        value('lookup_host', '查询域名', 'hostname'),
        value('username', '用户名'),
        secret('password', '密码或令牌'),
        value('interface', '触发更新的网络', 'uciname'),
        value('ip_network', '获取地址的网络', 'uciname'),
        flag('use_ipv6', '更新 IPv6 地址'),
        flag('use_https', '使用 HTTPS'),
      ],
    },
  ],
  'internet-detector': [
    {
      type: 'main',
      name: 'config',
      title: '检测服务',
      defs: [
        choice('mode', '工作模式', [
          ['0', '关闭'],
          ['1', '后台服务'],
          ['2', '按需检测'],
        ]),
      ],
    },
    {
      type: 'instance',
      table: true,
      nameLabel: '实例名称',
      title: '检测实例',
      cols: [
        ['.name', '名称'],
        ['description', '说明'],
        ['hosts', '目标主机'],
      ],
      defaults: { enabled: '1', check_type: '0', tcp_port: '53', interval_up: '30', interval_down: '5' },
      defs: [
        flag('enabled', '启用检测'),
        value('description', '实例说明'),
        choice(
          'check_type',
          '检测方式',
          [
            ['0', 'TCP'],
            ['1', 'ICMP'],
            ['2', 'URL'],
          ],
          '0',
        ),
        list('hosts', '目标主机', 'host', { depends: [{ check_type: '0' }, { check_type: '1' }] }),
        list('urls', '目标网址', undefined, { depends: [{ check_type: '2' }] }),
        value('tcp_port', 'TCP 端口', 'range(1,65535)', { depends: [{ check_type: '0' }] }),
        value('interval_up', '在线检测间隔（秒）', 'min(1)'),
        value('interval_down', '离线检测间隔（秒）', 'min(1)'),
      ],
    },
  ],
};

const processor = {
  type: 'init',
  title: '进程设置',
  defs: [
    flag('stdout', '记录标准输出', true),
    flag('stderr', '记录错误输出', true),
    flag('respawn', '异常退出后重启', true),
    value('user', '运行用户'),
    value('group', '运行组'),
    list('env', '环境变量'),
    list('conf_inc', '附加配置文件'),
  ],
};
const qosClass = [
  value('dscp_prio', '优先流 DSCP'),
  value('dscp_bulk', '大流量 DSCP'),
  value('bulk_trigger_pps', '大流量阈值（包/秒）', 'uinteger'),
  value('bulk_trigger_timeout', '阈值超时（秒）', 'uinteger'),
  value('prio_max_avg_pkt_len', '优先流最大平均包长', 'uinteger'),
];
const table = (type, title, defs) => ({
  type,
  title,
  defs,
  table: true,
  nameLabel: '配置名称',
  cols: [
    ['.name', '名称'],
    [defs[0].key, defs[0].title],
  ],
});
const qosInterface = settings.qosify[0];
const qosDefs = [
  ...qosInterface.defs,
  value('bandwidth', '双向带宽'),
  flag('nat', 'NAT 感知'),
  flag('host_isolate', '按主机隔离'),
  flag('autorate_ingress', '自动估算下载带宽'),
  value('options', 'CAKE 共用选项'),
  value('ingress_options', '下载 CAKE 选项'),
  value('egress_options', '上传 CAKE 选项'),
  choice('overhead_type', '链路开销类型', [
    'none',
    'manual',
    'ethernet',
    'pppoe-ptm',
    'pppoe-vcmux',
    'pppoe-llc',
    'bridged-ptm',
    'docsis',
  ]),
  value('overhead', '每包开销（字节）'),
  value('overhead_encap', '封装'),
  value('overhead_mpu', '最小包长'),
  value('overhead_vlan', 'VLAN 层数'),
];
settings.qosify = [
  table('interface', '接口带宽', qosDefs),
  table('device', '物理设备', qosDefs),
  table('class', '流量类别', [
    value('value', '双向 DSCP'),
    value('ingress', '下载 DSCP'),
    value('egress', '上传 DSCP'),
    ...qosClass,
  ]),
  {
    type: 'defaults',
    title: '默认分类',
    defs: [
      list('defaults', '分类规则文件'),
      value('timeout', '动态规则有效期', 'uinteger'),
      value('dscp_default_tcp', '默认 TCP 等级'),
      value('dscp_default_udp', '默认 UDP 等级'),
      value('dscp_icmp', 'ICMP 等级'),
      ...qosClass,
    ],
  },
];
settings.lucky[0].defs.push(flag('watchdog', '进程守护'), value('configdir', '配置目录'));
settings.tailscale[0].defs.push(value('state_file', '节点状态文件'));
settings.netifyd[0].defs.push(list('options', '额外采集选项'));
settings.netifyd[0] = {
  ...settings.netifyd[0],
  ...table('netifyd', '流量识别实例', settings.netifyd[0].defs),
};
settings.ttyd[0] = {
  ...settings.ttyd[0],
  ...table('ttyd', '终端实例', settings.ttyd[0].defs),
  defaults: { enable: '1', command: '/bin/login' },
};
settings['ddns-scripts'].push({ type: 'ddns', name: 'global', title: '全局设置', defs: [] });
settings['ddns-scripts'][0].defs.push(flag('use_api_check', '通过服务商 API 检查记录'));
for (const name of ['frpc', 'frps']) settings[name].push(processor);
settings.frpc[1].defs[0] = choice('type', '代理协议', [
  'tcp',
  'udp',
  'http',
  'https',
  'stcp',
  'sudp',
  'xtcp',
  'tcpmux',
]);
settings.frpc[1].defs.push(value('name', '实际代理名称'), list('_', '附加 INI 指令'));
for (const [name, groups] of Object.entries(settings))
  for (const group of groups) {
    const source =
      name === 'frpc' || name === 'frps'
        ? group.type === 'conf'
          ? name + (group.table ? '.rule' : '.common')
          : ''
        : (name === 'ddns-scripts' ? 'ddns' : name) + '.' + group.type;
    const fields = imported[source] || [];
    const indexes = new Set(group.defs.map((f) => f.key));
    for (const f of fields)
      if (!indexes.has(f.key)) group.defs.push({ ...f, tab: sectionTitles[f.tab] || f.tab });
  }
function InstalledConfig({ name, page, running, refresh, config, groups }) {
  const { confirm } = useFeedback();
  const choices = useResource('service-options/' + name, async () => {
    const load = (id) => execOk('/usr/libexec/openwrt-panel-service', ['choices', id]);
    if (name === 'hd-idle') {
      const { blockdevices } = JSON.parse(await execOk('/usr/bin/lsblk', diskCommand));
      return { disk: blockdevices.filter(d => Number(d.rota)).map(d => [d.name, ['/dev/' + d.name, d.tran, d.vendor?.trim(), d.model?.trim()].filter(Boolean).join(' · ')]) };
    }
    if (['watchcat', 'ksmbd-server', 'cloudflared', 'https-dns-proxy'].includes(name)) {
      const networks = (await call('network.interface','dump')).interface.map(n=>n.interface);
      const opts = {NetworkSelect:networks, interfaces:networks, force_dns_src_interface:networks};
      if (name === 'watchcat') opts.DeviceSelect = Object.keys(await call('network.device','status'));
      if (name === 'https-dns-proxy') {
        const [version, dhcp] = await Promise.all([execOk('/usr/sbin/https-dns-proxy',['-V']), call('uci','get',{config:'dhcp',type:'dnsmasq'})]);
        const supported = dohProviders.filter(p=>(!p.http2_only || /nghttp2/i.test(version)) && (!p.http3_only || /nghttp3/i.test(version)));
        opts.$provider = [['custom',tr('自定义')], ...supported.map(p=>[p.id,p.title])];
        opts.$variant = row => (dohProviders.find(p=>p.id === row.$provider)?.params?.option?.options || []).map(v=>[v.value,v.description]);
        opts.dnsmasq_config_update = ['*', '-', ...Object.values(dhcp.values || {}).map((s,i)=>s['.anonymous'] ? String(i) : s['.name'])];
      }
      return opts;
    }
    if (name === 'sqm-scripts') {
      const words = text=>text.trim().split(/\s+/).filter(Boolean);
      const [devices, scripts, qdiscs] = await Promise.all(
        ['sqm-devices','sqm-scripts','sqm-qdiscs'].map(id=>load(id).then(words))
      );
      const help = await Promise.all(scripts.map(async script=>{
        try {
          const {data} = await call('file','read',{path:'/usr/lib/sqm/'+script+'.help'});
          return [script,data];
        } catch (error) {
          if (error.code !== 4) throw error;
          return [script,''];
        }
      }));
      return {DeviceSelect:devices,script:scripts,qdisc:qdiscs,scriptHelp:help};
    }
    if (name === 'miniupnpd-nftables') {
      const [{interface:networks},{values:zones}] = await Promise.all([
        call('network.interface','dump'),call('uci','get',{config:'firewall',type:'zone'}),
      ]);
      const interfaces=networks.map(n=>n.interface);
      return {internal_iface:interfaces,external_iface:interfaces,external_iface6:interfaces,external_zone:Object.values(zones).map(z=>z.name)};
    }
    if (name === 'mwan3') return {track_method:(await load('mwan-track')).trim().split(/\s+/).filter(Boolean)};
    if (name === 'ddns-scripts')
      return { service_name: (await load(name)).trim().split('\n').filter(Boolean) };
    if (name !== 'banip') return {};
    const [feeds, countries] = await Promise.all([load('banip'), load('countries')]);
    return {
      ban_feed: Object.entries(JSON.parse(feeds)).map(([id, v]) => [
        id,
        id + (v.descr ? ' · ' + v.descr : ''),
      ]),
      ban_country: countries
        .trim()
        .split('\n')
        .map((line) => {
          const [id, , label] = line.split('\t');
          return [id, label || id];
        }),
    };
  });
  // These recipes need an explicit refresh of a running instance. Configuration,
  // runtime, and the rc.d links on the next boot are separate user choices.
  const applied = async (edits) => {
    try {
      if (name === 'sqm-scripts') {
        if (running && (await execOk('/usr/libexec/openwrt-panel-service', ['sqm-active'])).trim())
          await serviceAction('sqm', 'restart', confirm);
        choices.refresh();
        return;
      }
      if (!['tailscale', 'netifyd', 'banip', 'luci-app-openclash'].includes(name)) return;
      const unit = name === 'luci-app-openclash' ? 'openclash' : name;
      const state = (await call('rc', 'list', { name:unit }))[unit];
      if (!state || !Number(state.running)) return;
      const gate = name === 'netifyd' ? 'enabled' : name === 'banip' ? 'ban_enabled' : unit === 'openclash' ? 'enable' : null;
      let operation = 'restart';
      if (gate && edits.some((e) => Object.hasOwn(e.values || {}, gate) || e.unset?.includes(gate))) {
        const current = await call('uci', 'get', { config, type: unit });
        const enabled = Object.values(current.values || {}).some((row) =>
          ['1', 'yes', 'true', 'on'].includes(row[gate]),
        );
        operation = enabled ? 'restart' : 'stop';
      }
      await serviceAction(unit, operation, confirm);
    } finally {
      refresh();
    }
  };
  const form = useUciForm([config], {
    page: 'service-' + name,
    validate: (draft, base) => ({ ...validateGroups(groups.map((g) => [config, g.type, g.defs]))(draft, base), ...networkConfigErrors(config, draft), ...utilityErrors(config, draft, base) }),
    onApplied: applied,
  });
  if (!form.draft || form.error)
    return (
      <Tile icon={page.icon} title={tr('服务设置')}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  return <>
    {choices.error && <ReadError error={choices.error} retry={choices.refresh}/>}
    <ConfigView {...{ name, page, running, config, groups, form }} options={choices.data} installed />
  </>;
}
function ConfigView({ name, page, running, config, groups, form, installed, options = {} }) {
  if (name === 'mwan3') options = {...options,...mwanChoices(form)};
  return (
    <>
      {name === 'ttyd' &&
        form.base[config]
          .filter((r) => r['.type'] === 'ttyd' && !['0', 'off', 'false', 'no'].includes(r.enable))
          .map((r) => (
            <WebConsole
              key={[r['.name'], r.port, r.ssl].join('/')}
              available={installed}
              page={page}
              port={r.port || '7681'}
              secure={['1', 'on', 'true', 'yes'].includes(r.ssl)}
              running={running}
              fixed
            />
          ))}
      {name === 'sqm-scripts' && options.scriptHelp?.length > 0 && <Tile icon={page.icon} title={tr('队列脚本说明')}>
        {options.scriptHelp.map(([script,help])=><More key={script} title={script}><p className="tile__note">{help || tr('此脚本未提供说明。')}</p></More>)}
      </Tile>}
      {groups.map((g) =>
        g.table ? (
          <SectionTable
            key={g.title}
            {...g}
            title={tr(g.title)}
            nameLabel={tr(g.nameLabel)}
            options={options}
            form={form}
            config={config}
            icon={page.icon}
            nameRequired={g.nameRequired ?? true}
            ordered={installed && g.ordered}
            nameMaxLength={g.nameMaxLength ?? null}
          />
        ) : (
          <SingleGroup
            key={g.title}
            group={g}
            options={options}
            form={form}
            config={config}
            icon={page.icon}
          />
        ),
      )}
      {installed && <ExtraSettings {...{ form, config, groups }} icon={page.icon} />}
      {installed && <SaveBar form={form} />}
    </>
  );
}

function PreviewConfig({ config, groups, ...props }) {
  const [rows, update] = useState(() =>
    groups.filter((g) => !g.table).map((g, i) => ({ '.name': g.name || 'preview' + i, '.type': g.type })),
  );
  const form = {
    base: { [config]: rows },
    errors: {},
    sections: (_, type) => rows.filter((r) => !type || r['.type'] === type),
    changed: () => false,
    reload: () => {},
    add: (_, type, v, id) =>
      update((rs) => [...rs, { '.name': id || 'preview' + rs.length, '.type': type, ...v }]),
    set: (_, id, k, v) => update((rs) => rs.map((r) => (r['.name'] === id ? { ...r, [k]: v } : r))),
    remove: (_, id) => update((rs) => rs.filter((r) => r['.name'] !== id)),
  };
  return <ConfigView {...props} {...{ config, groups, form }} installed={false} />;
}
export default function ServiceConfig({ name, available = true, ...props }) {
  const config = ({'ksmbd-server':'ksmbd','ddns-scripts':'ddns','sqm-scripts':'sqm','miniupnpd-nftables':'upnpd','luci-app-mosdns':'mosdns','luci-app-openclash':'openclash','luci-app-homeproxy':'homeproxy'})[name] || name,
    groups = settings[name];
  if (!groups) return null;
  const Component = available ? InstalledConfig : PreviewConfig;
  return <Component {...props} {...{ name, config, groups }} />;
}
