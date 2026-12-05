import { tr, msg } from '../../i18n/language.js';
import { useId, useState } from 'react';
import { useUciForm } from '../../lib/useUciForm.js';
import { call, callMany } from '../../lib/ubus.js';
import { wireguardAction } from '../../lib/serviceGuard.js';
import { readFile } from '../../lib/fs.js';
import { field, fields } from '../../lib/formSchema.js';
import { ip4addr, ip6addr } from '../../lib/validate.js';
import { bytes, duration } from '../../lib/format.js';
import {
  Badge,
  Button,
  FormRow,
  IconButton,
  Input,
  Loading,
  ReadError,
  Select,
  Toolbar,
  ZoneBadge,
} from '../../ui/Fields.jsx';
import { Tile, Rows, Status } from '../../ui/Tile.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { IconPen, IconPower, IconRefresh, IconTrash } from '../../components/icons.jsx';
import { dustAway } from '../../ui/dissolve.js';
import { DataTable, Refresh, Resource, useAction, useResource, values, textValue } from '../PageTools.jsx';
import { Editor, FieldSet, SectionTable, saveRow } from '../ConfigEditor.jsx';
import { Single, optionsFrom, validateGroups } from './Settings.jsx';

const protocols = ['static', 'dhcp', 'dhcpv6', 'pppoe', 'ppp', 'none'];
const protoNames = {
  static: '静态地址',
  dhcp: 'DHCP 客户端',
  dhcpv6: 'DHCPv6 客户端',
  pppoe: 'PPPoE',
  ppp: 'PPP',
  wireguard: 'WireGuard',
  none: '未管理',
};
const protoField = field('proto', '协议', 'ListValue', {
  choices: protocols.map((p) => [p, protoNames[p]]),
});
const protocolFields = (proto, handlers) => {
  if (protocols.includes(proto)) return fields('protocol.' + proto);
  const discovered = Object.entries(handlers?.[proto]?.validate || {}).map(([key, value]) => {
    const v = String(value).replace(/^list\((.*)\)$/, '$1');
    return field(
      key,
      key,
      String(value).startsWith('list(') ? 'DynamicList' : v === 'bool' ? 'Flag' : 'Value',
      {
        datatype: {
          int: 'integer',
          uint: 'uinteger',
          ipaddr: 'ipaddr',
          ip4addr: 'ip4addr',
          ip6addr: 'ip6addr',
          port: 'port',
          hostname: 'hostname',
        }[v],
      },
    );
  });
  if (proto !== 'wireguard') return discovered;
  const tunnel = [
    field('private_key', tr('隧道私钥'), 'Value', { password: true, datatype: 'or(wgkey,"generate")', hint: tr('留空时由设备生成。') }),
    field('addresses', tr('隧道地址'), 'DynamicList', { datatype: 'ipmask' }),
    field('listen_port', tr('监听端口'), 'Value', { datatype: 'port' }),
    field('mtu', 'MTU', 'Value', { datatype: 'uinteger' }),
    field('fwmark', tr('防火墙标记')),
  ];
  return [...tunnel, ...discovered.filter((f) => !tunnel.some((known) => known.key === f.key))];
};
const optionsFor = (r, handlers) => [
  protoField,
  ...fields('interface.interface').filter((f) => !['proto', 'device'].includes(f.key)),
  field('device', tr('设备'), 'DeviceSelect'),
  ...protocolFields(r.proto, handlers)
    .filter((f) => !fields('interface.interface').some((o) => o.key === f.key))
    .map((f) => (f.key === 'ipaddr' ? { ...f, kind: 'DynamicList', datatype: 'ip4addr' } : f)),
  field('$zone', tr('防火墙区域'), 'ZoneSelect', { tab: 'firewall' }),
  ...(r.proto === 'static'
    ? fields('interface.dhcp').map((f) => ({
        ...f,
        key: '$dhcp_' + f.key,
        ucioption: undefined,
        depends: f.depends?.map((d) =>
          Object.fromEntries(Object.entries(d).map(([k, v]) => [k.startsWith('!') ? k : '$dhcp_' + k, v])),
        ),
        tab: 'dhcp',
      }))
    : []),
];
function setNetworkMembership(form, name, zone) {
  for (const z of form.sections('firewall', 'zone')) {
    const members = values(z.network).flatMap((v) => v.split(/\s+/)),
      has = members.includes(name);
    if (!has && z.name === zone) form.set('firewall', z['.name'], 'network', [...members, name]);
    if (has && z.name !== zone)
      form.set(
        'firewall',
        z['.name'],
        'network',
        members.filter((n) => n !== name),
      );
  }
}
function InterfaceCards({ page, form, options }) {
  const [editing, setEditing] = useState(null);
  const action = useAction(),
    { confirm } = useFeedback();
  const res = useResource('interfaces-live', async () => {
    const [{ interface: ifs }, handlers] = await Promise.all([
      call('network.interface', 'dump'),
      call('network', 'get_proto_handlers'),
    ]);
    const states = await callMany(
      ifs.map((i) => ['network.device', 'status', { name: i.l3_device || i.device || i.interface }]),
    );
    return {
      interfaces: Object.fromEntries(
        ifs.map((i, k) => [i.interface, { ...i, stats: states[k].statistics || {} }]),
      ),
      handlers,
    };
  });
  const zones = form.sections('firewall', 'zone'),
    getZone = (name) =>
      zones.find((z) =>
        values(z.network)
          .flatMap((n) => n.split(/\s+/))
          .includes(name),
      )?.name || '';
  const pool = (name) => form.sections('dhcp', 'dhcp').find((d) => d.interface === name);
  const open = (r) => {
    const original = r,
      name = r?.['.name'],
      dhcp = pool(name);
    const row = { ...(r || { proto: 'dhcp' }), $zone: getZone(name) };
    if (dhcp) {
      for (const [k, v] of Object.entries(dhcp)) if (!k.startsWith('.')) row['$dhcp_' + k] = v;
    }
    if (!dhcp) row.$dhcp_ignore = '1';
    setEditing({ original, initial: row });
  };
  const commit = (row, entered) => {
    const name = editing.original?.['.name'] || entered;
    const valuesToSave = { ...row };
    if (Array.isArray(valuesToSave.ipaddr) && valuesToSave.ipaddr.length === 1)
      valuesToSave.ipaddr = valuesToSave.ipaddr[0];
    saveRow(form, 'network', 'interface', editing.original, valuesToSave, name);
    setNetworkMembership(form, name, row.$zone);
    const current = pool(name);
    if (row.proto === 'static' && (current || row.$dhcp_ignore !== '1')) {
      const dhcp = Object.fromEntries(
        Object.entries(row)
          .filter(([k]) => k.startsWith('$dhcp_'))
          .map(([k, v]) => [k.slice(6), v]),
      );
      saveRow(form, 'dhcp', 'dhcp', current, { ...current, ...dhcp, interface: name });
    } else if (current && row.proto !== 'static') form.set('dhcp', current['.name'], 'ignore', '1');
  };
  const change = async (row, key, v, ask) => {
    if (key !== 'proto' || row.proto === v) return { ...row, [key]: v };
    if (
      !(await ask({
        title: tr('切换接口协议？'),
        body: tr('切换协议会清空这个接口的协议相关设置。'),
        action: tr('切换'),
      }))
    )
      return;
    const next = { ...row, proto: v };
    for (const f of protocolFields(row.proto, res.data?.handlers)) delete next[f.ucioption || f.key];
    if (v === 'wireguard' && !editing.original) next.auto = '0';
    return next;
  };
  const remove = async (r, card) => {
    const name = r['.name'];
    const peers = r.proto === 'wireguard' ? form.sections('network', 'wireguard_' + name) : [];
    if (
      !(await confirm({
        title: msg('删除接口 {0}？', name),
        body: msg('关联的区域成员和 DHCP 地址池也会从草稿中移除。{0}', peers.length ? msg('同时移除 {0} 个隧道对端。', peers.length) : ''),
        action: msg('删除'),
        danger: true,
      }))
    )
      return;
    await dustAway(card, () => {
      setNetworkMembership(form, name, '');
      const dhcp = pool(name);
      if (dhcp) form.remove('dhcp', dhcp['.name']);
      for (const peer of peers) form.remove('network', peer['.name']);
      form.remove('network', name);
    });
  };
  const operate = (name, up) =>
    action.run(async () => {
      if (
        !up &&
        !(await confirm({
          title: msg('停止接口 {0}？', name),
          body: msg('通过此接口连接的设备会暂时断网。'),
          action: msg('停止'),
          danger: true,
        }))
      )
        return;
      try {
        if (res.data?.interfaces[name]?.proto === 'wireguard' ||
          form.base.network.some(row => row['.name'] === name && row.proto === 'wireguard'))
          await wireguardAction(name, up, confirm);
        else await call('network.interface.' + name, up ? 'up' : 'down');
      } finally { res.refresh(); }
    });
  return (
    <Tile icon={page.icon} title={tr('网络接口')} side={<Refresh resource={res} />}>
      <Toolbar>
        <Button onClick={() => open(null)}>{tr('添加接口')}</Button>
      </Toolbar>
      <Resource resource={res}>
        {(runtime) => (
          <div className="cards">
            {form
              .sections('network', 'interface')
              .filter((r) => r['.name'] !== 'loopback')
              .map((r) => {
                const name = r['.name'],
                  info = runtime.interfaces[name] || {},
                  saved = form.base.network.find(row => row['.name'] === name),
                  bridge = form
                    .sections('network', 'device')
                    .find((d) => d.name === r.device && d.type === 'bridge');
                return (
                  <article className="card" key={name} data-disabled={!info.up ? '' : undefined}>
                    <div className="card-heading">
                      <b>{name}</b>
                      <Badge>{tr(protoNames[r.proto]) || r.proto}</Badge>
                      {getZone(name) && <ZoneBadge name={getZone(name)} />}
                    </div>
                    <p>
                      {r.device || tr('未指定设备')} {bridge && '· ' + tr('{0} 个成员', values(bridge.ports).length)}
                    </p>
                    <Status up={info.up} />
                    <Rows
                      rows={[
                        [tr('运行时间'), duration(info.uptime || 0)],
                        [
                          'IPv4',
                          values(info['ipv4-address'])
                            .map((a) => a.address + '/' + a.mask)
                            .join(tr('、')) || '—',
                        ],
                        [
                          'IPv6',
                          values(info['ipv6-address'])
                            .map((a) => a.address + '/' + a.mask)
                            .join(tr('、')) || '—',
                        ],
                        [
                          tr('接收 / 发送'),
                          bytes(info.stats?.rx_bytes || 0) + ' / ' + bytes(info.stats?.tx_bytes || 0),
                        ],
                      ]}
                    />
                    <Toolbar>
                      {[
                        [IconRefresh, tr(info.up ? '重启接口' : '启动接口'), () => operate(name, true), !saved || saved.proto !== r.proto],
                        [IconPower, tr('停止接口'), () => operate(name, false), !saved || saved.proto !== r.proto],
                        [IconPen, tr('编辑接口'), () => open(r)],
                        [IconTrash, tr('删除接口'), (e) => remove(r, e.currentTarget.closest('.card'))],
                      ].map(([icon, label, fn, disabled]) => (
                        <IconButton
                          key={label}
                          icon={icon}
                          label={label + ' ' + name}
                          onClick={fn}
                          disabled={action.busy || disabled}
                        />
                      ))}
                    </Toolbar>
                  </article>
                );
              })}
          </div>
        )}
      </Resource>
      {editing && (
        <Editor
          title={editing.original ? tr('编辑接口 {0}', editing.original['.name']) : tr('添加接口')}
          initial={editing.initial}
          defs={(r) => optionsFor(r, res.data?.handlers)}
          transform={change}
          options={{
            ...options,
            proto: [
              ...new Set([
                ...Object.keys(res.data?.handlers || {}),
                'static',
                'none',
                editing.initial.proto,
              ]),
            ]
              .filter(Boolean)
              .map((p) => [p, tr(protoNames[p]) || p]),
          }}
          nameRequired={!editing.original}
          names={form.sections('network').map((s) => s['.name'])}
          onClose={() => setEditing(null)}
          onSave={commit}
        />
      )}
    </Tile>
  );
}
function VlanId({ form, row, field }) {
  const errorId = useId();
  const error = form.errors[['network', row['.name'], field].join('/')];
  return <div className="vlan-id">
    <Input numeric aria-label="VLAN ID" aria-invalid={!!error} aria-describedby={error ? errorId : undefined}
      value={row[field] ?? row.vlan ?? ''} onChange={(value) => form.set('network', row['.name'], field, value)} />
    {error && <span id={errorId} className="frow__error">{error}</span>}
  </div>;
}
function VlanGrid({ form, device }) {
  const ports = values(device.ports),
    id = device.name;
  const rows = form.sections('network', 'bridge-vlan').filter((r) => r.device === id);
  const update = (r, p, v) => {
    const previous = values(r.ports),
      next = previous.filter((s) => s.split(':')[0] !== p);
    if (v.endsWith('*'))
      for (const other of rows.filter((o) => o !== r)) {
        const members = values(other.ports);
        if (members.some((s) => s.split(':')[0] === p && s.endsWith('*')))
          form.set(
            'network',
            other['.name'],
            'ports',
            members.map((s) => (s.split(':')[0] === p ? s.replace(/\*$/, '') : s)),
          );
      }
    if (v) next.push(p + ':' + v);
    form.set('network', r['.name'], 'ports', next);
  };
  return (
    <>
      <Toolbar>
        <Button
          onClick={() => {
            let vlan = 1;
            while (rows.some((r) => +r.vlan === vlan)) vlan++;
            if (vlan <= 4094) form.add('network', 'bridge-vlan', { device: id, vlan: String(vlan) });
          }}
        >
          {tr('添加 VLAN')}
        </Button>
      </Toolbar>
      <DataTable
        stack
        rows={rows}
        rowKey={(r) => r['.name']}
        cols={[
          [
            'vlan',
            'VLAN ID',
            {
              render: (r) => <VlanId form={form} row={r} field="vlan" />,
            },
          ],
          ...ports.map((p) => [
            p,
            p,
            {
              render: (r) => {
                const member = values(r.ports).find((s) => s.split(':')[0] === p);
                return (
                  <Select
                    aria-label={'VLAN ' + r.vlan + ' ' + p}
                    options={[
                      ['', tr('不加入')],
                      ['u', tr('不打标签')],
                      ['t', tr('打标签')],
                      ['u*', tr('主 VLAN')],
                      ['t*', tr('打标签的主 VLAN')],
                    ]}
                    value={member ? member.split(':')[1] || 'u' : ''}
                    onChange={(v) => update(r, p, v)}
                  />
                );
              },
            },
          ]),
        ]}
        actions={(r) => [
          { icon: IconTrash, label: tr('删除 VLAN'), onClick: () => form.remove('network', r['.name']) },
        ]}
      />
    </>
  );
}
function Devices({ page, form, options }) {
  return (
    <>
      <SectionTable
        form={form}
        config="network"
        type="device"
        icon={page.icon}
        title={tr('网络设备')}
        defs={fields('device.device')}
        options={options}
        cols={[
          ['name', tr('名称')],
          ['type', tr('类型'), { hideSmall: true, under: true }],
          ['macaddr', 'MAC'],
          ['mtu', 'MTU', { hideSmall: true, under: true }],
          ['ports', tr('成员'), { hideSmall: true }],
        ]}
        defaults={{ type: 'bridge' }}
      />
      {form
        .sections('network', 'device')
        .filter((r) => r.type === 'bridge')
        .map((d) => (
          <Tile key={d['.name']} icon={page.icon} title={tr('{0} · VLAN 过滤', d.name)}>
            <VlanGrid form={form} device={d} />
          </Tile>
        ))}
    </>
  );
}
function Switch({ form, page }) {
  const res = useResource('switch-info', async () => {
    const brd = JSON.parse(await readFile('/etc/board.json'));
    const data = await callMany(
      form
        .sections('network', 'switch')
        .map((s) => [
          'file',
          'exec',
          { command: '/sbin/swconfig', params: ['dev', s.name || s['.name'], 'show'] },
        ]),
    );
    return { topology: brd.switch || {}, states: data };
  });
  return form.sections('network', 'switch').map((s, i) => {
    const name = s.name || s['.name'],
      rows = form.sections('network', 'switch_vlan').filter((r) => r.device === name);
    const status = res.data?.states[i]?.stdout || '',
      ports = res.data?.topology[name]?.ports?.map((p) => String(p.num)) || [
        ...new Set([...status.matchAll(/Port (\d+):/g)].map((m) => m[1])),
      ];
    return (
      <Tile key={name} title={name} icon={page.icon} side={<Refresh resource={res} />}>
        <Resource resource={res}>
          {() => (
            <>
              <div className="port-grid">
                {ports.map((p) => {
                  const line = status.split('link: port:' + p + ' ')[1]?.split('\n')[0];
                  return (
                    <div className="card" key={p}>
                      <b>{tr('端口 {0}', p)}</b>
                      <Status up={line?.includes('link:up')} />
                      <p>{line?.match(/speed:(\S+)/)?.[1] || '—'}</p>
                    </div>
                  );
                })}
              </div>
              <FieldSetForSwitch form={form} s={s} />
              <Toolbar>
                <Button
                  onClick={() => {
                    let id = 1;
                    while (rows.some((r) => +(r.vid || r.vlan) === id)) id++;
                    form.add('network', 'switch_vlan', { device: name, vlan: String(id), vid: String(id) });
                  }}
                >
                  {tr('添加 VLAN')}
                </Button>
              </Toolbar>
              <DataTable
                scroll
                rows={rows}
                rowKey={(r) => r['.name']}
                cols={[
                  [
                    'vid',
                    'VLAN ID',
                    {
                      render: (r) => <VlanId form={form} row={r} field="vid" />,
                    },
                  ],
                  ...ports.map((p) => [
                    p,
                    p,
                    {
                      render: (r) => {
                        const members = textValue(r.ports).split(/[\s、]+/),
                          member = members.find((v) => v.replace(/[tu]$/, '') === p);
                        return (
                          <Select
                            aria-label={tr('端口 {0}', p)}
                            options={[
                              ['', tr('关')],
                              ['u', tr('不打标签')],
                              ['t', tr('打标签')],
                            ]}
                            value={member ? (member.endsWith('t') ? 't' : 'u') : ''}
                            onChange={(val) => {
                              if (val === 'u')
                                for (const other of rows.filter((o) => o !== r)) {
                                  const items = String(other.ports || '').split(/\s+/);
                                  if (items.includes(p) || items.includes(p + 'u'))
                                    form.set(
                                      'network',
                                      other['.name'],
                                      'ports',
                                      items.filter((v) => v !== p && v !== p + 'u').join(' '),
                                    );
                                }
                              form.set(
                                'network',
                                r['.name'],
                                'ports',
                                [
                                  ...members.filter((s) => s && s !== member),
                                  ...(val ? [p + (val === 't' ? 't' : '')] : []),
                                ].join(' '),
                              );
                            }}
                          />
                        );
                      },
                    },
                  ]),
                ]}
                actions={(r) => [
                  {
                    icon: IconTrash,
                    label: tr('删除 VLAN'),
                    onClick: () => form.remove('network', r['.name']),
                  },
                ]}
              />
            </>
          )}
        </Resource>
      </Tile>
    );
  });
}
const FieldSetForSwitch = ({ form, s }) => (
  <FieldSet defs={fields('sw.switch')} row={s} set={(k, v) => form.set('network', s['.name'], k, v)} />
);
export default function Interfaces({ page, tab }) {
  const sw = page.id === 'switch';
  const [newAddress, setAddress] = useState('');
  const form = useUciForm(sw ? ['network'] : ['network', 'dhcp', 'firewall'], {
    page: page.id,
    validate: (draft, base) => {
      const errors = validateGroups([['network', 'globals', fields('interface.globals')]])(draft, base);
      const seen = new Map();
      for (const r of draft.network.filter((s) => ['bridge-vlan', 'switch_vlan'].includes(s['.type']))) {
        const k = r['.type'] === 'bridge-vlan' ? 'vlan' : 'vid',
          value = r[k] ?? r.vlan,
          scope = [r['.type'], r.device, Number(value)].join('/');
        const before = base?.network?.find((s) => s['.name'] === r['.name']);
        const modified = !before || before[k] !== r[k] || before.vlan !== r.vlan;
        if (modified && (!/^\d+$/.test(value) || +value < 1 || +value > 4094))
          errors['network/' + r['.name'] + '/' + k] = tr('VLAN ID 需要在 1 到 4094 之间。');
        const earlier = seen.get(scope);
        if (earlier && (modified || earlier.modified))
          errors['network/' + (modified ? r['.name'] : earlier.name) + '/' + k] =
            tr('同一设备不能重复使用这个 VLAN ID。');
        seen.set(scope, { name: r['.name'], modified });
      }
      return errors;
    },
  });
  if (!form.draft || form.error)
    return (
      <div className="bento">
        <Tile icon={page.icon} title={page.title}>
          {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
        </Tile>
      </div>
    );
  const options = optionsFrom(form),
    lan = form.sections('network', 'interface').find((r) => r['.name'] === 'lan');
  const changed = form.edits.some(
    (e) =>
      e.config === 'network' &&
      e.section === 'lan' &&
      (e.kind === 'remove' ||
        ['device', 'proto', 'ipaddr', 'netmask'].some((k) => form.changed('network', 'lan', k))),
  );
  const ip = values(lan?.ipaddr)[0]?.split('/')[0],
    staticAddress =
      lan?.proto === 'static' && ip && (ip4addr(ip) || ip6addr(ip))
        ? location.protocol +
          '//' +
          (ip6addr(ip) ? '[' + ip + ']' : ip) +
          (location.port ? ':' + location.port : '') +
          '/'
        : '';
  const destination = newAddress || staticAddress;
  return (
    <div className="bento">
      {sw ? (
        <Switch form={form} page={page} />
      ) : tab === 'devices' ? (
        <Devices {...{ page, form, options }} />
      ) : tab === 'globals' ? (
        <>
          <Single
            {...{ form, options }}
            config="network"
            type="globals"
            name="globals"
            icon={page.icon}
            title={tr('全局网络选项')}
            defs={fields('interface.globals')}
          />
          {['dsl', 'atm-bridge']
            .filter((type) => form.sections('network', type).length)
            .map((type) => (
              <Single
                key={type}
                {...{ form, options, type }}
                config="network"
                icon={page.icon}
                title={type}
                defs={fields('interface.' + type)}
              />
            ))}
        </>
      ) : (
        <InterfaceCards {...{ page, form, options }} />
      )}
      {changed && (
        <Tile icon={page.icon} title={tr('确认管理地址')}>
          <FormRow label={tr('应用后的访问地址')} hint={tr('请确认新地址。90 秒内未能确认时，路由器会恢复旧配置。')}>
            <Input inputMode="url" value={destination} onChange={setAddress} placeholder="http://192.168.1.1/" />
          </FormRow>
        </Tile>
      )}
      {Object.keys(form.errors).length > 0 && (
        <p className="wide-tools" role="alert">
          {Object.values(form.errors)[0]}
        </p>
      )}
      <SaveBar
        form={
          changed && !destination
            ? { ...form, errors: { ...form.errors, address: tr('填写新管理地址') } }
            : form
        }
        newAddress={changed ? destination : undefined}
      />
    </div>
  );
}
