import { tr, msg } from '../../i18n/language.js';
import { call } from '../../lib/ubus.js';
import { serviceAction } from '../../lib/serviceGuard.js';
import { execOk } from '../../lib/fs.js';
import { trackedWrite } from '../../lib/historyActivity.js';
import { useUciForm } from '../../lib/useUciForm.js';
import {
  addressChange,
  dnsAddresses,
  masks,
  moduleStatus,
  networkErrors,
  personalEncryption,
  wifiErrors,
  wizardAddress,
  wizardGroups,
  wizardServices,
} from '../../lib/wizard.js';
import {
  Button,
  DynamicList,
  FormRow,
  Input,
  Loading,
  Password,
  ReadError,
  Select,
  Toolbar,
} from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Refresh, Resource, useResource, useAction } from '../PageTools.jsx';

function Network({ page, tab }) {
  const lan = tab === 'lan',
    name = lan ? 'lan' : 'wan';
  const form = useUciForm(['network'], {
    page: 'wizard-' + name,
    validate: (data) => networkErrors(data.network.find((r) => r['.name'] === name)),
  });
  if (form.error) return <ReadError error={form.error} retry={form.reload} />;
  if (form.loading) return <Loading />;
  const row = form.sections('network', 'interface').find((r) => r['.name'] === name);
  const set = (key, value) => form.set('network', name, key, value);
  const address = wizardAddress(row);
  const original = wizardAddress(form.base.network.find((r) => r['.name'] === name)).ip;
  let newAddress;
  if (lan && address.ip && original !== address.ip && !form.errors.ip) {
    const url = new URL(location.origin);
    url.hostname = address.ip;
    newAddress = url.origin;
  }
  const protocols = [
    ['dhcp', 'DHCP'],
    ['static', tr('静态地址')],
    ['pppoe', 'PPPoE'],
  ];
  if (row && !protocols.some(([p]) => p === row.proto))
    protocols.push([row.proto || '', row.proto || tr('未设置')]);
  return (
    <>
      <Tile icon={page.icon} title={tr(lan ? '局域网' : '上网设置')} side={<Refresh resource={form} />}>
        {!row ? (
          <Button onClick={() => form.add('network', 'interface', { proto: lan ? 'static' : 'dhcp' }, name)}>
            {tr('添加接口')}
          </Button>
        ) : (
          <>
            <FormRow label={tr('接口设备')}>
              <Input
                value={row.device || row.ifname || ''}
                onChange={(v) => set(row.ifname && !row.device ? 'ifname' : 'device', v)}
                mono
              />
            </FormRow>
            <FormRow label={tr('接口协议')}>
              <Select value={row.proto || ''} options={protocols} onChange={(v) => set('proto', v)} />
            </FormRow>
            {row.proto === 'static' && (
              <>
                <FormRow label={tr(lan ? '管理地址' : 'IPv4 地址')} error={form.errors.ip}>
                  <Input
                    inputMode="decimal"
                    value={address.ip}
                    onChange={(v) => set(...addressChange(row, 'ip', v))}
                    mono
                  />
                </FormRow>
                <FormRow label={tr('子网掩码')} error={form.errors.mask}>
                  <Select
                    value={address.mask}
                    options={masks}
                    onChange={(v) => set(...addressChange(row, 'mask', v))}
                  />
                </FormRow>
                <FormRow label={tr('IPv4 网关')} error={form.errors.gateway}>
                  <Input
                    inputMode="decimal"
                    value={row.gateway || ''}
                    onChange={(v) => set('gateway', v)}
                    mono
                  />
                </FormRow>
              </>
            )}
            {row.proto === 'pppoe' && (
              <>
                <FormRow label={tr('PPPoE 用户名')}>
                  <Input value={row.username || ''} onChange={(v) => set('username', v)} />
                </FormRow>
                <FormRow label={tr('PPPoE 密码')}>
                  <Password value={row.password || ''} onChange={(v) => set('password', v)} />
                </FormRow>
              </>
            )}
            {row.proto !== 'static' && (
              <FormRow label={tr('使用上游 DNS')}>
                <Select
                  value={row.peerdns ?? '1'}
                  options={[
                    ['1', tr('是')],
                    ['0', tr('否')],
                  ]}
                  onChange={(v) => set('peerdns', v)}
                />
              </FormRow>
            )}
            <FormRow label={tr('自定义 DNS')} error={form.errors.dns}>
              <DynamicList
                label={tr('DNS 地址')}
                values={dnsAddresses(row)}
                onChange={(v) => set('dns', v)}
              />
            </FormRow>
          </>
        )}
        <Toolbar>
          <a className="sbtn" href="#/interfaces">
            {tr('网络接口')}
          </a>
        </Toolbar>
      </Tile>
      <SaveBar form={form} newAddress={newAddress} />
    </>
  );
}

function Wireless({ page }) {
  const form = useUciForm(['wireless'], {
    page: 'wizard-wifi',
    validate: (draft, base) => {
      const changed = draft.wireless.filter((r) =>
        ['ssid', 'key', 'encryption'].some(
          (k) => r[k] !== base.wireless.find((b) => b['.name'] === r['.name'])?.[k],
        ),
      );
      return wifiErrors(changed);
    },
  });
  if (form.error) return <ReadError error={form.error} retry={form.reload} />;
  if (form.loading) return <Loading />;
  const aps = form.sections('wireless', 'wifi-iface').filter((r) => r.mode === 'ap');
  return (
    <>
      {!aps.length && (
        <Tile icon={page.icon} title={tr('无线设置')}>
          <p>{tr('设备上没有无线接入点。')}</p>
          <a className="sbtn" href="#/wireless">
            {tr('无线网络')}
          </a>
        </Tile>
      )}
      {aps.map((row) => {
        const id = row['.name'],
          radio = form.sections('wireless', 'wifi-device').find((r) => r['.name'] === row.device);
        const set = (k, v) => form.set('wireless', id, k, v);
        const mode = row.encryption || 'none',
          modes = radio?.band === '6g' ? ['sae', 'owe'] : ['none', 'psk2', 'sae', 'sae-mixed', 'owe'];
        if (!modes.includes(mode)) modes.push(mode);
        return (
          <Tile icon={page.icon} title={[row.device, radio?.band, id].filter(Boolean).join(' · ')} key={id}>
            <FormRow label="SSID" error={form.errors[id + '.ssid']}>
              <Input value={row.ssid || ''} onChange={(v) => set('ssid', v)} />
            </FormRow>
            <FormRow label={tr('无线加密')}>
              <Select
                value={mode}
                options={modes}
                onChange={(v) => {
                  set('encryption', v);
                  if (v === 'none' || v === 'owe') set('key', '');
                }}
              />
            </FormRow>
            {personalEncryption(mode) && (
              <FormRow label={tr('无线密码')} error={form.errors[id + '.key']}>
                <Password value={row.key || ''} onChange={(v) => set('key', v)} />
              </FormRow>
            )}
          </Tile>
        );
      })}
      <SaveBar form={form} />
    </>
  );
}
function OptionalServices({ page }) {
  const state = useResource('wizard/services', () => call('rc', 'list')),
    action = useAction(),
    { confirm } = useFeedback();
  async function operate(name, operation) {
    if (
      operation === 'stop' &&
      !(await confirm({
        title: msg('停止 {0}？', name),
        body: msg('使用此服务的连接可能中断。'),
        action: msg('停止'),
        danger: true,
      }))
    )
      return;
    try { await serviceAction(name, operation, confirm); } finally { state.refresh(); }
  }
  return (
    <Tile icon={page.icon} title={tr('可选服务')} side={<Refresh resource={state} />}>
      <Resource resource={state}>
        {(units) =>
          Object.entries(wizardServices).map(([name, label]) => {
            const unit = units[name];
            return (
              <FormRow key={name} label={tr(label)} hint={name}>
                {!unit ? (
                  <span>{tr('未安装')}</span>
                ) : (
                  <Toolbar>
                    <Button
                      busy={action.busy}
                      onClick={() => action.run(() => operate(name, Number(unit.running) ? 'stop' : 'start'))}
                    >
                      {tr(Number(unit.running) ? '停止' : '启动')}
                    </Button>
                    <Button
                      busy={action.busy}
                      onClick={() =>
                        action.run(() => operate(name, Number(unit.enabled) ? 'disable' : 'enable'))
                      }
                    >
                      {tr(Number(unit.enabled) ? '关闭开机启动' : '启用开机启动')}
                    </Button>
                  </Toolbar>
                )}
              </FormRow>
            );
          })
        }
      </Resource>
    </Tile>
  );
}
const moduleHelper = '/usr/libexec/openwrt-panel-wizard-modules';
function Modules({ page }) {
  const state = useResource('wizard/modules', async () =>
      moduleStatus(await execOk(moduleHelper, ['status'])),
    ),
    action = useAction(),
    { confirm } = useFeedback();
  async function change(row, mode, revision) {
    if (
      !(await confirm({
        title: msg(mode === 'off' ? '停用 {0} 模块？' : '启用 {0} 模块？', tr(wizardGroups[row.id])),
        body: msg('模块加载设置在下次启动时生效。'),
        action: msg(mode === 'off' ? '停用' : '启用'),
        danger: mode === 'off',
      }))
    )
      return;
    try {
      await trackedWrite('/etc/modules.conf', () => execOk(moduleHelper, ['set', row.id, mode, revision]));
    } finally {
      state.refresh();
    }
  }
  return (
    <Tile icon={page.icon} title={tr('内核模块')} side={<Refresh resource={state} />}>
      <p className="tile__note">{tr('模块加载设置在下次启动时生效。')}</p>
      <Resource resource={state}>
        {({ revision, groups }) =>
          groups.map((row) => (
            <FormRow key={row.id} label={tr(wizardGroups[row.id])} hint={row.modules.join(', ')}>
              <Toolbar>
                <span>
                  {tr(row.state === 'on' ? '允许加载' : row.state === 'off' ? '禁止加载' : '部分允许')}
                </span>
                {row.state !== 'on' && (
                  <Button busy={action.busy} onClick={() => action.run(() => change(row, 'on', revision))}>
                    {tr('启用')}
                  </Button>
                )}
                {row.state !== 'off' && (
                  <Button busy={action.busy} onClick={() => action.run(() => change(row, 'off', revision))}>
                    {tr('停用')}
                  </Button>
                )}
              </Toolbar>
            </FormRow>
          ))
        }
      </Resource>
    </Tile>
  );
}
export default function Wizard({ page, tab = 'wan' }) {
  return (
    <div className="bento">
      {tab === 'modules' ? (
        <Modules page={page} />
      ) : tab === 'services' ? (
        <OptionalServices page={page} />
      ) : tab === 'wifi' ? (
        <Wireless page={page} />
      ) : (
        <Network key={tab} page={page} tab={tab} />
      )}
    </div>
  );
}
