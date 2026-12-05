import { msg, tr } from '../../i18n/language.js';
import { useState } from 'react';
import { field } from '../../lib/formSchema.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { wireguardAction } from '../../lib/serviceGuard.js';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Button, FormRow, Input, Loading, ReadError, Select, Toolbar } from '../../ui/Fields.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { parseWireguard, encodeWireguard, wireguardKey } from '../../lib/wireguardConfig.js';
import { saveBlob, useAction } from '../PageTools.jsx';
import { UploadField } from '../system/Files.jsx';
import { SectionTable } from '../ConfigEditor.jsx';

const peerFields = [
  field('description', '名称'),
  field('public_key', '对端公钥', 'Value', { datatype: 'wgkey', rmempty: false }),
  field('preshared_key', '预共享密钥', 'Value', { datatype: 'wgkey', password: true }),
  field('allowed_ips', '允许的地址', 'DynamicList', { datatype: 'ipmask' }),
  field('route_allowed_ips', '为允许的地址添加路由', 'Flag'),
  field('endpoint_host', '对端主机', 'Value', { datatype: 'host' }),
  field('endpoint_port', '对端端口', 'Value', { datatype: 'range(1,65535)', placeholder: '51820' }),
  field('persistent_keepalive', '保活间隔（秒）', 'Value', { datatype: 'range(0,65535)' }),
  field('disabled', '停用对端', 'Flag'),
];
const interfaceFields = [
  field('private_key', '隧道私钥', 'Value', { password: true, datatype: 'or(wgkey,"generate")' }),
  field('addresses', '隧道地址', 'DynamicList', { datatype: 'ipmask' }),
  field('listen_port', '监听端口', 'Value', { datatype: 'port' }),
  field('mtu', 'MTU', 'Value', { datatype: 'uinteger' }),
  field('fwmark', '防火墙标记'),
  field('tunlink', '底层网络接口'),
  field('nohostroute', '禁止自动创建对端主机路由', 'Flag'),
  field('ip6prefix', '委派的 IPv6 前缀', 'DynamicList', { datatype: 'ip6prefix' }),
  field('dns', 'DNS 服务器', 'DynamicList'),
  field('auto', '开机启用接口', 'Flag', { default: '1' }),
];
export default function WireGuardPeers({ page, available, status, refresh }) {
  const { confirm } = useFeedback();
  const form = useUciForm(['network'], { page: 'wireguard-peers', onApplied: refresh }),
    action = useAction();
  const [selected, choose] = useState(''),
    [newName, setNewName] = useState('');
  if (form.error || !form.draft)
    return (
      <Tile icon={page.icon} title={tr('隧道接口')}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  const tunnels = form.sections('network', 'interface').filter((r) => r.proto === 'wireguard'),
    current = tunnels.find((r) => r['.name'] === selected) || tunnels[0];
  const id = current?.['.name'],
    type = 'wireguard_' + id;
  const saved = form.base.network.some(row => row['.name'] === id && row.proto === 'wireguard');
  const up = Array.isArray(status?.active) ? status.active.includes(id) : null;
  const operate = start => action.run(async () => {
    if (!start && !(await confirm({ title: msg('停止接口 {0}？', id),
      body: msg('通过此接口连接的设备会暂时断网。'), action: msg('停止'), danger: true }))) return;
    try { await wireguardAction(id, start, confirm); } finally { refresh(); }
  });
  const newValid =
    /^[A-Za-z0-9_]{1,15}$/.test(newName) && !form.sections('network').some((r) => r['.name'] === newName);
  function remove(r) {
    for (const p of form.sections('network', 'wireguard_' + r['.name'])) form.remove('network', p['.name']);
    form.remove('network', r['.name']);
  }
  return (
    <>
      <SectionTable
        title={tr('隧道接口')}
        icon={page.icon}
        form={form}
        config="network"
        type="interface"
        filter={(r) => r.proto === 'wireguard'}
        defs={interfaceFields}
        nameRequired
        nameLabel={tr('隧道名称')}
        defaults={{ proto: 'wireguard', auto: '0' }}
        cols={[
          ['.name', tr('名称')],
          ['addresses', tr('地址')],
          ['listen_port', tr('监听端口')],
        ]}
        onRemove={remove}
        removeHint={tr('此接口下的对端也将删除，保存并应用后生效。')}
        extraEditor={(row, set) => (
          <Button onClick={() => set('private_key', wireguardKey(true))}>{tr('生成新的隧道私钥')}</Button>
        )}
      />
      {current && (
        <SectionTable
          key={id}
          form={form}
          config="network"
          type={type}
          title={tr('隧道对端')}
          icon={page.icon}
          defs={peerFields}
          side={
            <Select
              aria-label={tr('WireGuard 接口')}
              options={tunnels.map((r) => r['.name'])}
              value={id}
              onChange={choose}
            />
          }
          cols={[
            ['description', tr('名称')],
            ['endpoint_host', tr('对端主机')],
            ['allowed_ips', tr('允许的地址')],
          ]}
          extraEditor={(row, set) => (
            <Button onClick={() => set('preshared_key', wireguardKey())}>{tr('生成预共享密钥')}</Button>
          )}
        >
          {available && <Toolbar>
            {up !== true && <Button disabled={!saved || !!form.dirty || action.busy || form.busy} onClick={() => operate(true)}>{tr('启动接口')}</Button>}
            {up !== false && <Button disabled={!saved || !!form.dirty || action.busy || form.busy} onClick={() => operate(false)}>{tr('停止接口')}</Button>}
          </Toolbar>}
        </SectionTable>
      )}
      <Tile icon={page.icon} title={tr('导入与导出')}>
        <FormRow label={tr('导入为新隧道')}>
          <Input value={newName} onChange={setNewName} placeholder="wg0" />
        </FormRow>
        <Toolbar>
          <UploadField
            label={tr('导入 WireGuard 配置')}
            accept=".conf,text/plain"
            disabled={!newValid || !available || action.busy}
            onFile={(file) =>
              action.run(async () => {
                const data = parseWireguard(await file.text());
                form.add('network', 'interface', { ...data.device, auto: '0' }, newName);
                for (const peer of data.peers) form.add('network', 'wireguard_' + newName, peer);
                choose(newName);
                setNewName('');
              })
            }
          />
          {current && (
            <Button
              onClick={() =>
                saveBlob(new Blob([encodeWireguard(current, form.sections('network', type))]), id + '.conf')
              }
            >
              {tr('导出所选隧道（含密钥）')}
            </Button>
          )}
        </Toolbar>
      </Tile>
      {available && <SaveBar form={form} />}
    </>
  );
}
