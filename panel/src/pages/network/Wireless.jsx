import { tr, msg } from '../../i18n/language.js';
import { useState } from 'react';
import { call, callMany } from '../../lib/ubus.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { field, fields } from '../../lib/formSchema.js';
import { uciname } from '../../lib/validate.js';
import { leaseData, secureName } from '../../lib/statusData.js';
import { duration } from '../../lib/format.js';
import { IconPen, IconPlus, IconPower, IconTrash } from '../../components/icons.jsx';
import { Badge, Button, Loading, ReadError, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { Dialog, useFeedback } from '../../ui/Feedback.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { DataTable, Refresh, Resource, useAction, useResource, values } from '../PageTools.jsx';
import { Editor, saveRow } from '../ConfigEditor.jsx';
import { optionsFrom } from './Settings.jsx';
import { Signal } from '../status/Telemetry.jsx';

const featureNames = ['sae', 'owe', 'eap', 'wep', 'suiteb192', 'mesh', 'wps', '11r'];
async function wifiRuntime() {
  const [status, leases, capability] = await Promise.all([
    call('network.wireless', 'status'),
    leaseData(false),
    callMany(
      ['hostapd', 'wpa_supplicant'].flatMap((binary) => [
        ['file', 'stat', { path: '/usr/sbin/' + binary }],
        ...featureNames.map((f) => [
          'file',
          'exec',
          { command: '/usr/sbin/' + binary, params: ['-v' + f] },
        ]),
      ]),
    ),
  ]);
  const caps = Object.fromEntries(
    ['ap', 'sta'].map((mode, i) => {
      const at = i * (featureNames.length + 1);
      return [
        mode,
        {
          present: Boolean(capability[at]?.type),
          ...Object.fromEntries(featureNames.map((f, j) => [f, capability[at + j + 1]?.code === 0])),
        },
      ];
    }),
  );
  const runtime = {};
  for (const [radio, r] of Object.entries(status)) {
    const ifaces = (r.interfaces || []).filter((i) => i.ifname);
    const pairs = await callMany(
      ifaces.flatMap((i) => [
        ['iwinfo', 'info', { device: i.ifname }],
        ['iwinfo', 'assoclist', { device: i.ifname }],
      ]),
    );
    const device = ifaces[0]?.ifname || radio;
    const lookups = await callMany(
      ['freqlist', 'txpowerlist', 'countrylist'].map((m) => ['iwinfo', m, { device }]),
    );
    runtime[radio] = {
      device,
      up: r.up,
      ifaces: ifaces.map((v, i) => ({ ...v, info: pairs[2 * i], peers: pairs[2 * i + 1]?.results || [] })),
      freq: lookups[0].results || [],
      power: lookups[1].results || [],
      countries: lookups[2].results || [],
    };
  }
  return { runtime, caps, leases: leases.v4 };
}
const encModes = (row, radio, caps) => {
  const c = caps[row.mode?.startsWith('sta') ? 'sta' : 'ap'],
    six = radio.band === '6g';
  return [
    'none',
    ...(c.present && !six ? ['psk2', 'psk-mixed', 'psk'] : []),
    ...(c.sae ? (six ? ['sae'] : ['sae', 'sae-mixed', 'sae-compat']) : []),
    ...(c.owe ? ['owe'] : []),
    ...(c.eap ? (six ? ['wpa3'] : ['wpa', 'wpa2', 'wpa3', 'wpa3-mixed']) : []),
    ...(c.suiteb192 ? ['wpa3-192'] : []),
    ...(c.wep && !six ? ['wep-open', 'wep-shared'] : []),
  ];
};
function ScanJoin({ device, onClose, onJoin }) {
  const res = useResource(
    device,
    async () => (await call('iwinfo', 'scan', { device }, { timeout: 45000 })).results || [],
  );
  return (
    <Dialog wide title={tr('扫描并加入')} onClose={onClose} footer={<Button onClick={onClose}>{tr('关闭')}</Button>}>
      <Toolbar>
        <Button busy={res.busy} onClick={res.refresh}>
          {tr('重新扫描')}
        </Button>
      </Toolbar>
      <Resource resource={res}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.bssid}
            cols={[
              ['ssid', 'SSID'],
              ['bssid', 'BSSID', { hideSmall: true, under: true }],
              ['channel', tr('信道')],
              ['signal', tr('信号'), { render: (r) => <Signal value={r.signal} /> }],
              ['encryption', tr('加密'), { render: (r) => secureName(r.encryption) }],
            ]}
            actions={(r) => [
              { icon: IconPlus, label: tr('加入 {0}', r.ssid || r.bssid), onClick: () => onJoin(r) },
            ]}
            onRowClick={onJoin}
          />
        )}
      </Resource>
    </Dialog>
  );
}
export default function Wireless({ page }) {
  const runtime = useResource('wireless', wifiRuntime),
    action = useAction(),
    { confirm } = useFeedback();
  const form = useUciForm(['wireless', 'network', 'firewall'], {
    page: 'wireless',
    onApplied: runtime.refresh,
  });
  const [editor, setEditor] = useState(null),
    [scan, setScan] = useState(null);
  if (!form.draft || form.error || !runtime.data || runtime.error)
    return (
      <div className="bento">
        <Tile icon={page.icon} title={tr('无线设备')}>
          {form.error || runtime.error ? (
            <ReadError
              error={form.error || runtime.error}
              retry={() => {
                form.reload();
                runtime.refresh();
              }}
            />
          ) : (
            <Loading />
          )}
        </Tile>
      </div>
    );
  const { caps, leases } = runtime.data,
    options = optionsFrom(form);
  const edit = (radio, original, device = false, seed = {}) => {
    const r = {
      ...(original ||
        (device
          ? {}
          : { device: radio['.name'], mode: 'ap', network: ['lan'], encryption: 'none', ...seed })),
    };
    if (!device && r.encryption?.startsWith('wep')) {
      r.$slot = r.key || '1';
      for (let i = 1; i <= 4; i++) if (r['key' + i]?.startsWith('s:')) r['key' + i] = r['key' + i].slice(2);
    }
    if (!device) {
      const [enc, ...rest] = String(r.encryption || 'none').split('+');
      r.encryption = enc;
      r.cipher = rest.join('+');
      if (r.wds === '1' && ['ap', 'sta'].includes(r.mode)) r.mode += '-wds';
    }
    setEditor({ radio, original, row: r, device });
  };
  const save = (row) => {
    const r = { ...row },
      device = editor.device;
    if (!device) {
      if (r.$create === '1') {
        form.add('network', 'interface', { proto: 'dhcp' }, r.$networkName);
        r.network = [r.$networkName];
        const zone = form.sections('firewall', 'zone').find((z) => z.name === r.$zone);
        if (zone) {
          const members = values(zone.network).flatMap((s) => s.split(/\s+/));
          if (!members.includes(r.$networkName))
            form.set('firewall', zone['.name'], 'network', [...members, r.$networkName]);
        }
      }
      if (r.encryption?.startsWith('wep')) {
        r.key = r.$slot || '1';
        for (let i = 1; i <= 4; i++) {
          const value = r['key' + i];
          if (value && [5, 13].includes(value.length)) r['key' + i] = 's:' + value;
        }
      }
      if (r.mode?.endsWith('-wds')) {
        r.mode = r.mode.slice(0, -4);
        r.wds = '1';
      } else delete r.wds;
      if (r.cipher && r.cipher !== 'auto' && !['none', 'owe'].includes(r.encryption))
        r.encryption += '+' + r.cipher;
      delete r.cipher;
      if (!/^(psk|sae|wep)/.test(r.encryption)) delete r.key;
    }
    saveRow(form, 'wireless', device ? 'wifi-device' : 'wifi-iface', editor.original, r);
  };
  const peers = [];
  const radios = form.sections('wireless', 'wifi-device');
  return (
    <div className="bento">
      {radios.map((r) => {
        const id = r['.name'],
          info = runtime.data.runtime[id] || { ifaces: [] },
          live = info.ifaces[0]?.info || {};
        const networks = form.sections('wireless', 'wifi-iface').filter((n) => n.device === id);
        for (const iface of info.ifaces)
          for (const client of iface.peers)
            peers.push({
              ...client,
              ifname: iface.ifname,
              id: iface.ifname + client.mac,
              ssid: iface.info.ssid,
              hostname: leases.find((l) => l.mac.toLowerCase() === client.mac.toLowerCase())?.name,
            });
        return (
          <Tile
            key={id}
            icon={page.icon}
            title={
              (live.hardware?.name || id) +
              ' · ' +
              ({ '2g': '2.4 GHz', '5g': '5 GHz', '6g': '6 GHz' }[r.band] || r.band || tr('无线'))
            }
            side={
              <Toggle
                label={tr('启用 {0}', id)}
                checked={r.disabled !== '1'}
                onChange={(v) => form.set('wireless', id, 'disabled', v ? '0' : '1')}
              />
            }
          >
            <div className="badges">
              {[
                tr('信道 {0}', r.channel || live.channel || tr('自动')),
                r.htmode,
                live.txpower != null ? live.txpower + ' dBm' : r.txpower && r.txpower + ' dBm',
                r.country,
              ]
                .filter(Boolean)
                .map((v) => (
                  <Badge key={v}>{v}</Badge>
                ))}
            </div>
            <Toolbar>
              <Button onClick={() => edit(r, r, true)}>{tr('设备配置')}</Button>
              <Button onClick={() => setScan(r)}>{tr('扫描并加入')}</Button>
              <Button onClick={() => edit(r, null)}>{tr('添加网络')}</Button>
            </Toolbar>
            <DataTable
              rows={networks}
              rowKey={(n) => n['.name']}
              cols={[
                ['ssid', tr('网络名称')],
                ['mode', tr('模式')],
                ['encryption', tr('加密方式')],
                [
                  'peers',
                  tr('已连接设备'),
                  { render: (n) => info.ifaces.find((i) => i.section === n['.name'])?.peers.length || 0 },
                ],
                [
                  'disabled',
                  tr('启用'),
                  {
                    render: (n) => (
                      <Toggle
                        label={tr('启用 {0}', n.ssid)}
                        checked={n.disabled !== '1'}
                        onChange={(v) => form.set('wireless', n['.name'], 'disabled', v ? '0' : '1')}
                      />
                    ),
                  },
                ],
              ]}
              onRowClick={(n) => edit(r, n)}
              actions={(n) => [
                { icon: IconPen, label: tr('编辑无线网络'), onClick: () => edit(r, n) },
                {
                  icon: IconTrash,
                  label: tr('删除无线网络'),
                  danger: true,
                  onClick: async () => {
                    if (
                      await confirm({ title: msg('删除无线网络？'), body: n.ssid, action: msg('删除'), danger: true })
                    )
                      form.remove('wireless', n['.name']);
                  },
                },
              ]}
            />
          </Tile>
        );
      })}
      <Tile icon={page.icon} title={tr('已连接设备')} side={<Refresh resource={runtime} />}>
        <DataTable
          rows={peers}
          cols={[
            ['hostname', tr('设备名')],
            ['mac', 'MAC'],
            ['ssid', tr('所在网络')],
            ['signal', tr('信号'), { render: (r) => <Signal value={r.signal} /> }],
            ['rx', tr('接收'), { render: (r) => (r.rx?.rate || 0) / 1000 + ' Mbit/s' }],
            ['tx', tr('发送'), { render: (r) => (r.tx?.rate || 0) / 1000 + ' Mbit/s' }],
            [
              'connected_time',
              tr('在线时长'),
              { render: (r) => (r.connected_time != null ? duration(r.connected_time) : '—') },
            ],
          ]}
          actions={(r) => [
            {
              label: tr('断开连接'),
              icon: IconPower,
              onClick: () =>
                action.run(async () => {
                  if (await confirm({ title: msg('断开此设备？'), body: r.mac, action: msg('断开'), danger: true })) {
                    await call('hostapd.' + r.ifname, 'del_client', {
                      addr: r.mac,
                      deauth: true,
                      reason: 5,
                      ban_time: 60000,
                    });
                    runtime.refresh();
                  }
                }),
            },
          ]}
        />
      </Tile>
      {scan && (
        <ScanJoin
          device={runtime.data.runtime[scan['.name']]?.device || scan['.name']}
          onClose={() => setScan(null)}
          onJoin={(n) => {
            const radio = scan;
            setScan(null);
            const auth = n.encryption?.authentication || [];
            const networks = form.sections('network', 'interface').map((r) => r['.name']);
            let next = 'wwan',
              number = 2;
            while (networks.includes(next)) next = 'wwan' + number++;
            edit(radio, null, false, {
              $joining: true,
              $create: '1',
              $networkName: next,
              $zone: form.sections('firewall', 'zone').find((z) => z.name === 'wan')?.name || '',
              mode: 'sta',
              ssid: n.ssid,
              bssid: n.bssid,
              encryption: n.encryption?.enabled
                ? auth.includes('sae')
                  ? 'sae'
                  : auth.includes('eap')
                    ? 'wpa2'
                    : 'psk2'
                : 'none',
              network: [],
            });
          }}
        />
      )}
      {editor && (
        <Editor
          title={
            editor.device
              ? tr('设备配置')
              : editor.row.$joining
                ? tr('加入网络')
                : editor.original
                  ? tr('编辑无线网络')
                  : tr('添加无线网络')
          }
          initial={editor.row}
          defs={(row) => {
            if (editor.device) return fields('radio.wifi-device');
            const join = editor.row.$joining
              ? [
                  field('$create', tr('创建上行接口'), 'Flag'),
                  field('$networkName', tr('新接口名称'), 'Value', {
                    rmempty: false,
                    datatype: 'uciname',
                    depends: [{ $create: '1' }],
                  }),
                  field('$zone', tr('新接口的防火墙区域'), 'ZoneSelect', { depends: [{ $create: '1' }] }),
                ]
              : [];
            return [...join, ...fields('radio.wifi-iface')]
              .filter((f) => !(row.$create === '1' && f.key === 'network'))
              .filter(
                (f) =>
                  (caps.ap['11r'] || caps.sta['11r'] || f.tab !== 'roaming') &&
                  (caps.ap.wps || f.key !== 'wps_pushbutton'),
              )
              .map((f) => (f.key === 'key' ? { ...f, rmempty: false } : f));
          }}
          options={{
            ...options,
            network: options.NetworkSelect,
            mode: [
              'ap',
              'sta',
              'ap-wds',
              'sta-wds',
              'adhoc',
              ...(caps.ap.mesh || caps.sta.mesh ? ['mesh'] : []),
            ],
            encryption: (row) => encModes(row, editor.radio, caps),
            channel: [
              'auto',
              ...(runtime.data.runtime[editor.radio['.name']]?.freq || []).map((f) => String(f.channel)),
            ],
            txpower: (runtime.data.runtime[editor.radio['.name']]?.power || []).map((p) => [
              String(p.dbm),
              p.dbm + ' dBm',
            ]),
            country: (runtime.data.runtime[editor.radio['.name']]?.countries || []).map((c) => [
              c.cc || c.iso3166,
              c.country || c.cc,
            ]),
            htmode:
              runtime.data.runtime[editor.radio['.name']]?.ifaces[0]?.info?.htmodes ||
              [editor.radio.htmode].filter(Boolean),
          }}
          validate={(r) => {
            if (editor.device) return {};
            const issues = {};
            if (r.mode !== 'mesh' && (!r.ssid || new TextEncoder().encode(r.ssid).length > 32))
              issues.ssid = tr('填写 1 到 32 字节的 SSID。');
            if (
              r.$create === '1' &&
              (!uciname(r.$networkName || '') ||
                r.$networkName.length > 15 ||
                form.sections('network').some((s) => s['.name'] === r.$networkName))
            )
              issues.$networkName = tr('请填写未使用的接口名，最多 15 个字符。');
            if (r.encryption?.startsWith('wep') && !r['key' + (r.$slot || '1')])
              issues['key' + (r.$slot || '1')] = tr('填写当前使用的密钥。');
            return issues;
          }}
          onClose={() => setEditor(null)}
          onSave={save}
        />
      )}
      <SaveBar form={form} />
    </div>
  );
}
