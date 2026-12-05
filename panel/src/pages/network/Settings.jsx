import { tr } from '../../i18n/language.js';
import { useState } from 'react';
import { decodeRecord, encodeRecord, recordErrors } from '../../lib/dnsRecord.js';
import { displayField, field, fields, fieldIssue, visible } from '../../lib/formSchema.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { useFeatures } from '../../lib/features.js';
import { exec, readFile } from '../../lib/fs.js';
import { call } from '../../lib/ubus.js';
import { host, macaddr } from '../../lib/validate.js';
import { duration } from '../../lib/format.js';
import { leaseData } from '../../lib/statusData.js';
import { Tile } from '../../ui/Tile.jsx';
import {
  Badge,
  Button,
  Empty,
  FormRow,
  Input,
  Loading,
  ReadError,
  Segmented,
  Select,
  Toggle,
  Toolbar,
  ZoneBadge,
} from '../../ui/Fields.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { FieldSet, Editor, SectionTable, saveRow } from '../ConfigEditor.jsx';
import { DataTable, Refresh, Resource, textValue, useAction, useResource, values } from '../PageTools.jsx';
import { IconPen } from '../../components/icons.jsx';

export function optionsFrom(form) {
  const networks = form
    .sections('network', 'interface')
    .map((s) => [s['.name'], s['.name'] + ' · ' + (s.proto || '')]);
  const devices = [
    ...new Set(
      form
        .sections('network')
        .flatMap((s) => [s.device, ...(s['.type'] === 'device' ? [s.name, ...values(s.ports)] : [])])
        .filter((s) => s && !s.startsWith('@')),
    ),
  ];
  return {
    NetworkSelect: networks,
    DeviceSelect: devices,
    ZoneSelect: form.sections('firewall', 'zone').map((r) => r.name),
    CBIProtocolSelect: ['tcp', 'udp', 'icmp', 'ipv6-icmp', 'esp', 'all'],
  };
}
export function Single({
  form,
  config,
  type,
  title,
  icon,
  defs,
  all = defs,
  options = {},
  children,
  name,
  rows: specified,
}) {
  const rows = specified || form.sections(config, type);
  return (rows.length ? rows : [null]).map((row, i) => (
    <Tile
      key={row?.['.name'] || type}
      icon={icon}
      title={rows.length > 1 ? title + ' · ' + (row['.anonymous'] ? i + 1 : row['.name']) : title}
      side={<Refresh resource={form} />}
    >
      <FieldSet
        defs={defs}
        all={all}
        row={row || {}}
        options={options}
        set={(key, v) => {
          if (row) form.set(config, row['.name'], key, v);
          else form.add(config, type, { [key]: v }, name);
        }}
        changed={(k) => row && form.changed(config, row['.name'], k)}
        errors={Object.fromEntries(
          defs.map((f) => [f.key, form.errors[[config, row?.['.name'], f.key].join('/')]]),
        )}
      />
      {children}
    </Tile>
  ));
}
export function validateGroups(groups) {
  return (draft, base) => {
    const errors = {};
    for (const [config, type, defs] of groups)
      for (const r of draft[config] || []) {
        if (r['.type'] !== type) continue;
        const before = base?.[config]?.find((s) => s['.name'] === r['.name']);
        for (const f of defs)
          if (visible(f, r, defs) && JSON.stringify(before?.[f.key]) !== JSON.stringify(r[f.key])) {
            const msg = fieldIssue(f, r);
            if (msg) errors[[config, r['.name'], f.key].join('/')] = msg;
          }
      }
    return errors;
  };
}
const policy = ['ACCEPT', 'DROP', 'REJECT'];
const dhcpTabs = {
  tags: 'tagsparent',
  pxe: 'pxe_tftp',
  filter: 'filteropts',
  dnssec: 'dnssecopt',
  records: 'dnsrecords',
};
const names = {
  relay: 'DHCP 中继',
  tag: '匹配标签',
  match: '设置标签',
  vendorclass: '厂商类别',
  userclass: '用户类别',
  boot: 'PXE 启动项',
  boot6: 'IPv6 PXE 启动项',
  host: '静态地址分配',
  domain: '主机名',
  srvhost: 'SRV 记录',
  mxhost: 'MX 记录',
  cname: 'CNAME 记录',
  dnsrr: '自定义 DNS 记录',
  ipset: 'IP 集',
  hostrecord: '主机记录',
};
function Routing({ form, page, tab, options }) {
  const type = { routes4: 'route', routes6: 'route6', rules4: 'rule', rules6: 'rule6' }[tab],
    rule = type.startsWith('rule');
  const defs = fields('routing.' + type);
  const prepare = (r) => {
    if (rule || r.target?.includes('/') || !r.target) return r;
    const mask = r.netmask || '',
      bits = mask.includes('.')
        ? mask
            .split('.')
            .map((n) => Number(n).toString(2))
            .join('')
            .replaceAll('0', '').length
        : Number(mask) || (type === 'route6' ? 128 : 32);
    return { ...r, target: r.target + '/' + bits };
  };
  return (
    <SectionTable
      {...{ form, options, type }}
      config="network"
      title={page.tabs.find((t) => t.id === tab).title}
      icon={page.icon}
      defs={defs}
      ordered
      enabled="disabled"
      prepare={prepare}
      commit={(original, edited) => {
        const row = { ...edited };
        if (!rule && row.target !== original?.target) delete row.netmask;
        saveRow(form, 'network', type, original, row);
      }}
      cols={
        rule
          ? [
              ['priority', tr('优先级'), { hideSmall: true }],
              ['in', tr('入站接口'), { hideSmall: true, under: true }],
              ['src', tr('来源'), { hideSmall: true }],
              ['out', tr('出站接口'), { hideSmall: true, under: true }],
              ['dest', tr('目标')],
              ['lookup', tr('路由表'), { hideSmall: true }],
            ]
          : [
              ['interface', tr('接口'), { hideSmall: true, under: 2 }],
              ['target', tr('目标网络'), { render: (r) => prepare(r).target }],
              ['gateway', tr('网关'), { hideSmall: true, under: true }],
              ['metric', tr('跃点数'), { hideSmall: true }],
              ['table', tr('路由表'), { hideSmall: true }],
            ]
      }
    />
  );
}
function hostErrors(r) {
  return r.name || values(r.mac).some(Boolean) || values(r.duid).some(Boolean)
    ? {}
    : { name: tr('至少填写主机名、MAC 地址或 DUID 中的一项。') };
}
function LeaseTables({ form, page, res, options }) {
  const [editing, setEditing] = useState(null);
  const convert = (r, v6) =>
    setEditing(
      v6
        ? { name: r.name || '', duid: r.duid ? [r.duid] : [], hostid: r.hostid || '' }
        : { name: r.name || '', mac: [r.mac], ip: r.ip },
    );
  return (
    <>
      <Resource resource={res}>
        {(data) =>
          ['v4', 'v6'].map((k, i) => (
            <Tile
              key={k}
              icon={page.icon}
              title={i ? tr('DHCPv6 活动租约') : tr('DHCPv4 活动租约')}
              side={<Refresh resource={res} />}
            >
              <DataTable
                rows={data[k]}
                cols={[
                  ['name', tr('主机名')],
                  [i ? 'duid' : 'mac', i ? 'DUID' : 'MAC', { hideSmall: true, under: true, mono: true }],
                  ['ip', i ? tr('IPv6 地址') : tr('IPv4 地址')],
                  [
                    'expires',
                    tr('剩余租期'),
                    {
                      hideSmall: true,
                      render: (r) =>
                        i
                          ? r.valid != null
                            ? duration(r.valid)
                            : '—'
                          : r.expires
                            ? duration(Math.max(0, r.expires - Date.now() / 1000))
                            : tr('永久'),
                    },
                  ],
                ]}
                actions={(r) => [{ primary: true, label: tr('设为静态'), icon: IconPen, onClick: () => convert(r, i) }]}
              />
            </Tile>
          ))
        }
      </Resource>
      {editing && (
        <Editor
          title={tr('设为静态')}
          validate={hostErrors}
          initial={editing}
          defs={fields('dhcp.host')}
          options={options}
          onClose={() => setEditing(null)}
          onSave={(row) => saveRow(form, 'dhcp', 'host', null, row)}
        />
      )}
    </>
  );
}
function DhcpDns({ form, page, tab, options }) {
  const dns = page.id === 'dns',
    features = useFeatures();
  const needLease = ['leases', 'static'].includes(tab);
  const res = useResource([page.id, tab].join('/'), async () => {
    if (!needLease) return {};
    const data = await leaseData(features.odhcpd);
    if (tab === 'static')
      data.arp = (await readFile('/proc/net/arp'))
        .split('\n')
        .slice(1)
        .map((l) => l.trim().split(/\s+/))
        .filter((a) => macaddr(a[3] || ''));
    return data;
  });
  const opts = {
    ...options,
    mac: [
      ...new Set([...(res.data?.v4 || []).map((r) => r.mac), ...(res.data?.arp || []).map((r) => r[3])]),
    ],
    ip: [...new Set([...(res.data?.v4 || []).map((r) => r.ip), ...(res.data?.arp || []).map((r) => r[0])])],
  };
  if (tab === 'leases') return <LeaseTables {...{ form, page, res }} options={opts} />;
  const defs = fields(page.id + '.dnsmasq').filter((f) => f.tab === (dhcpTabs[tab] || tab));
  const types =
    {
      static: ['host'],
      relay: ['relay'],
      tags: ['tag', 'match', 'vendorclass', 'userclass'],
      pxe: ['boot', ...(features.odhcpd ? ['boot6'] : [])],
      records: ['domain', 'srvhost', 'mxhost', 'cname', 'dnsrr'],
      custom: ['hostrecord', 'domain', 'cname'],
      ipsets: ['ipset'],
    }[tab] || [];
  return (
    <>
      {defs.length > 0 && (
        <Single
          form={form}
          config="dhcp"
          type="dnsmasq"
          title={page.tabs.find((t) => t.id === tab).title}
          icon={page.icon}
          defs={defs}
          all={fields(page.id + '.dnsmasq')}
          options={opts}
        />
      )}
      {!dns && features.odhcpd && tab === 'general' && (
        <Single
          form={form}
          config="dhcp"
          type="odhcpd"
          title={tr('IPv6 地址分配')}
          icon={page.icon}
          defs={fields('dhcp.odhcpd')}
          options={opts}
        />
      )}
      {types.map((type) => {
        const fs = fields(page.id + '.' + type);
        return (
          <SectionTable
            key={type}
            form={form}
            config="dhcp"
            type={type}
            title={tr(names[type])}
            icon={page.icon}
            defs={fs}
            options={opts}
            prepare={type === 'dnsrr' ? decodeRecord : undefined}
            validate={type === 'dnsrr' ? recordErrors : type === 'host' ? hostErrors : undefined}
            commit={
              type === 'dnsrr'
                ? (original, row) =>
                    saveRow(form, 'dhcp', type, original, { ...row, hexdata: encodeRecord(row) })
                : undefined
            }
            cols={(type === 'host'
              ? ['name', 'mac', 'ip', 'leasetime', 'duid', 'hostid'].map((k) => fs.find((f) => f.key === k))
              : fs.slice(0, 5)
            )
              .filter(Boolean)
              .map((f) => [f.key, displayField(f).title, type === 'host'
                ? { hideSmall: !['name', 'ip'].includes(f.key), under: f.key === 'mac' } : {}])}
          />
        );
      })}
    </>
  );
}
function Firewall({ form, page, tab, options }) {
  const groups = { zones: 'zone', forwards: 'redirect', rules: 'rule', snats: 'nat', ipsets: 'ipset' },
    type = groups[tab];
  const defs = fields('firewall.' + type),
    common = { form, config: 'firewall', type, icon: page.icon, options };
  if (type === 'zone') {
    const zones = form.sections('firewall', 'zone').map((r) => r.name),
      links = form.sections('firewall', 'forwarding');
    const forwards = (r, k) =>
      links.filter((l) => l[k] === r.name).map((l) => l[k === 'src' ? 'dest' : 'src']);
    return (
      <>
        <Single
          {...common}
          type="defaults"
          title={tr('默认设置')}
          defs={fields('firewall.defaults')}
          options={{ input: policy, output: policy, forward: policy }}
        />
        <SectionTable
          {...common}
          stack
          title={tr('区域')}
          defs={[
            ...defs,
            field('$out', tr('允许转发到'), 'MultiValue'),
            field('$in', tr('允许从这些区域转发'), 'MultiValue'),
          ]}
          options={{
            ...options,
            input: policy,
            output: policy,
            forward: policy,
            $out: (r) => zones.filter((n) => n !== r.name),
            $in: (r) => zones.filter((n) => n !== r.name),
          }}
          prepare={(r) => ({ ...r, $out: forwards(r, 'src'), $in: forwards(r, 'dest') })}
          validate={(r) =>
            form.sections('firewall', 'zone').some((z) => z.name === r.name && z['.name'] !== r['.name'])
              ? { name: tr('区域名称已存在。') }
              : {}
          }
          removeHint={tr('该区域及引用它的转发和规则将在保存时删除。')}
          onRemove={(r) => {
            for (const s of form
              .sections('firewall')
              .filter(
                (s) =>
                  ['forwarding', 'rule', 'redirect', 'nat'].includes(s['.type']) &&
                  (s.src === r.name || s.dest === r.name),
              ))
              form.remove('firewall', s['.name']);
            form.remove('firewall', r['.name']);
          }}
          commit={(original, r) => {
            if (original && r.name !== original.name)
              for (const s of form
                .sections('firewall')
                .filter((s) => ['rule', 'redirect', 'nat'].includes(s['.type'])))
                for (const key of ['src', 'dest'])
                  if (s[key] === original.name) form.set('firewall', s['.name'], key, r.name);
            saveRow(form, 'firewall', 'zone', original, r);
            for (const [direction, picked] of [
              ['src', r.$out],
              ['dest', r.$in],
            ]) {
              const other = direction === 'src' ? 'dest' : 'src',
                existing = links.filter((l) => l[direction] === original?.name);
              for (const link of existing)
                if (!picked.includes(link[other])) form.remove('firewall', link['.name']);
                else if (original.name !== r.name) form.set('firewall', link['.name'], direction, r.name);
              for (const name of picked)
                if (!existing.some((l) => l[other] === name))
                  form.add('firewall', 'forwarding', { [direction]: r.name, [other]: name });
            }
          }}
          cols={[
            ['name', tr('区域'), { render: (r) => <ZoneBadge name={r.name} /> }],
            ...['input', 'output', 'forward'].map((k, i) => [
              k,
              [tr('入站'), tr('出站'), tr('转发')][i],
              {
                render: (r) => (
                  <Select
                    aria-label={r.name + ' ' + k}
                    value={r[k] || 'REJECT'}
                    options={policy}
                    onChange={(v) => form.set('firewall', r['.name'], k, v)}
                  />
                ),
              },
            ]),
            ...['masq', 'mtu_fix'].map((k, i) => [
              k,
              i ? tr('MSS 钳制') : tr('动态伪装'),
              {
                render: (r) => (
                  <Toggle
                    label={r.name + ' ' + k}
                    checked={r[k] === '1'}
                    onChange={(v) => form.set('firewall', r['.name'], k, v ? '1' : '0')}
                  />
                ),
              },
            ]),
            ['network', tr('接口')],
            [
              '$out',
              tr('允许转发到'),
              { render: (r) => forwards(r, 'src').map((n) => <ZoneBadge key={n} name={n} />) },
            ],
          ]}
        />
      </>
    );
  }
  const title = page.tabs.find((t) => t.id === tab).title;
  const defaults =
    type === 'redirect'
      ? { target: 'DNAT', src: 'wan', dest: 'lan', proto: ['tcp', 'udp'] }
      : type === 'rule'
        ? { target: 'ACCEPT', src: 'wan', dest: 'lan', proto: ['tcp', 'udp'] }
        : type === 'nat'
          ? { target: 'SNAT', src: 'lan' }
          : {};
  const desc = (r) => (
    <span className="rule-description">
      {r.family || 'IPv4/IPv6'} {textValue(r.proto) || tr('全部协议')} · <ZoneBadge name={r.src || tr('本机')} />{' '}
      <span className="mono">
        {[textValue(r.src_ip), r.src_dport || r.src_port].filter(Boolean).join(' · ')}
      </span>{' '}
      → <ZoneBadge name={r.dest || tr('本机')} />{' '}
      <span className="mono">{[textValue(r.dest_ip), r.dest_port].filter(Boolean).join(' · ')}</span>
    </span>
  );
  return (
    <SectionTable
      key={type}
      {...common}
      title={title}
      defs={defs}
      defaults={defaults}
      prepare={(r) =>
        type === 'rule' && r.target === 'MARK' ? { ...r, target: r.set_mark ? 'MARK_SET' : 'MARK_XOR' } : r
      }
      commit={(original, row) => {
        const r = { ...row };
        if (type === 'rule') {
          if (r.target !== 'MARK_SET') delete r.set_mark;
          if (r.target !== 'MARK_XOR') delete r.set_xmark;
          if (['MARK_SET', 'MARK_XOR'].includes(r.target)) r.target = 'MARK';
        }
        saveRow(form, 'firewall', type, original, r);
      }}
      enabled="enabled"
      hideEnabledSmall={type === 'ipset'}
      ordered={type !== 'ipset'}
      cols={
        type === 'ipset'
          ? [
              ['name', tr('名称')],
              ['family', tr('地址族'), { hideSmall: true }],
              ['match', tr('匹配'), { hideSmall: true }],
              ['entry', tr('条目'), { render: (r) => <><span className="wide-value">{textValue(r.entry) || '—'}</span><span className="small-value">{values(r.entry).length}</span></> }],
            ]
          : [
              ['name', tr('名称')],
              ['$match', tr('匹配条件'), { render: desc, hideSmall: true, under: true }],
              [
                'target',
                tr('动作'),
                {
                  render: (r) => (
                    <Badge>
                      {{ ACCEPT: tr('接受'), DROP: tr('丢弃'), REJECT: tr('拒绝') }[r.target] || r.target || 'DNAT'}
                    </Badge>
                  ),
                },
              ],
            ]
      }
    />
  );
}
export function Diagnostics({ page }) {
  const [address, setAddress] = useState('openwrt.org'),
    [family, setFamily] = useState('IPv4'),
    [result, setResult] = useState(null),
    [attempt, setAttempt] = useState(false);
  const action = useAction(),
    features = useFeatures();
  const devs = useResource('diagnostic-interfaces', async () => [
    ...new Set(
      (await call('network.interface', 'dump')).interface
        .map((r) => r.device)
        .filter((d) => d && !d.startsWith('@')),
    ),
  ]);
  const [iface, setIface] = useState('');
  const run = (name) =>
    action.run(async () => {
      setAttempt(true);
      if (name !== 'ARP Scan' && !host(address)) return;
      const v6 = family === 'IPv6';
      const op = {
        Ping: v6 ? 'ping6' : 'ping4',
        Traceroute: v6 ? 'trace6' : 'trace4',
        Nslookup: 'dns',
        'ARP Scan': 'arp',
      }[name];
      setResult(null);
      const reply = await exec('/usr/libexec/openwrt-panel-diagnose', [
        op,
        op === 'arp' ? iface || devs.data?.[0] : address,
      ]);
      setResult(reply);
    });
  return (
    <div className="bento">
      <Tile title={tr('网络诊断')} icon={page.icon}>
        <FormRow label={tr('目标地址')} error={attempt && !host(address) && tr('填写有效的主机名或 IP 地址。')}>
          <Input value={address} onChange={setAddress} />
        </FormRow>
        <Toolbar>
          <Segmented label={tr('地址族')} options={['IPv4', 'IPv6']} value={family} onChange={setFamily} />
          {['Ping', 'Traceroute', 'Nslookup'].map((n) => (
            <Button key={n} disabled={action.busy} onClick={() => run(n)}>
              {n}
            </Button>
          ))}
          {features.arpScan && devs.data?.length > 0 && (
            <>
              <Select
                aria-label={tr('扫描接口')}
                options={devs.data}
                value={iface || devs.data[0]}
                onChange={setIface}
              />
              <Button disabled={action.busy} onClick={() => run('ARP Scan')}>
                ARP Scan
              </Button>
            </>
          )}
        </Toolbar>
        {(action.busy || result) && (
          <pre className="logview" role="status">
            {action.busy ? tr('正在执行…') : [result.stdout, result.stderr, tr('退出码 {0}', result.code)].filter(Boolean).join('\n')}
          </pre>
        )}
      </Tile>
    </div>
  );
}
export default function NetworkSettings({ page, tab }) {
  const id = page.id;
  const configs =
    id === 'routing' ? ['network'] : id === 'firewall' ? ['firewall', 'network'] : ['dhcp', 'network'];
  const form = useUciForm(configs, {
    page: id,
    validate: validateGroups(
      id === 'firewall'
        ? [['firewall', 'defaults', fields('firewall.defaults')]]
        : [
            ['dhcp', 'dnsmasq', fields(id + '.dnsmasq')],
            ['dhcp', 'odhcpd', fields('dhcp.odhcpd')],
          ],
    ),
  });
  if (form.loading || form.error)
    return (
      <div className="bento">
        <Tile icon={page.icon} title={page.title}>
          {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
        </Tile>
      </div>
    );
  const Component = id === 'routing' ? Routing : id === 'firewall' ? Firewall : DhcpDns;
  return (
    <div className="bento">
      <Component key={tab} {...{ page, tab, form }} options={optionsFrom(form)} />
      <SaveBar form={form} />
    </div>
  );
}
