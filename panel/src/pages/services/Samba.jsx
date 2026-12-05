import { useId, useState } from 'react';
import { IconKey, IconTrash } from '../../components/icons.jsx';
import { msg, tr } from '../../i18n/language.js';
import { readFile } from '../../lib/fs.js';
import {
  prepareSettings,
  prepareShare,
  sambaCall,
  sambaSettings,
  shareChanges,
  shareDefaults,
  shareFields,
  shareHost,
  shareIssues,
  timeMachineFields,
  validateSamba,
} from '../../lib/samba.js';
import { call } from '../../lib/ubus.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { Dialog, useFeedback } from '../../ui/Feedback.jsx';
import { Button, FormRow, Input, Loading, Password, ReadError, Toolbar } from '../../ui/Fields.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { saveRow, SectionTable } from '../ConfigEditor.jsx';
import { DataTable, Refresh, Resource, useAction, useResource } from '../PageTools.jsx';
import { Single } from '../network/Settings.jsx';

function AccountDialog({ account, close, refresh, accountCall, maxBytes }) {
  const adding = account === '';
  const [name, setName] = useState(account),
    [password, setPassword] = useState('');
  const [attempt, setAttempt] = useState(false);
  const action = useAction(),
    formId = useId();
  const validName =
    !adding || (/^[a-z_][a-z0-9_.-]{0,31}$/.test(name) && !['root', 'nobody'].includes(name));
  const validPassword =
    password.length > 0 &&
    new TextEncoder().encode(password).length <= maxBytes &&
    !/[\r\n\u0000]/.test(password);
  const submit = (event) => {
    event.preventDefault();
    setAttempt(true);
    if (validName && validPassword)
      action.run(
        async () => {
          await accountCall(adding ? 'add' : 'password', { name, password });
          setPassword('');
          close();
          refresh();
        },
        adding ? msg('SMB 账户已添加。') : msg('SMB 密码已更新。'),
      );
  };
  return (
    <Dialog
      title={adding ? tr('添加 SMB 账户') : tr('更改 SMB 密码')}
      compact
      onClose={action.busy ? undefined : close}
      dirty={!!password || name !== account}
      footer={
        <>
          <Button disabled={action.busy} onClick={close}>
            {tr('取消')}
          </Button>
          <Button type="submit" form={formId} variant="primary" busy={action.busy}>
            {tr('确定')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <FormRow
          label={tr('用户名')}
          error={
            attempt &&
            !validName &&
            tr('新账户名可用小写字母、数字、下划线、点和短横线，最多 32 个字符，以字母或下划线开头。')
          }
          hint={adding && tr('可使用已有的普通本地用户。新用户仅用于文件共享。')}
        >
          <Input value={name} onChange={setName} readOnly={!adding} autoComplete="off" />
        </FormRow>
        <FormRow label={tr('SMB 密码')} error={attempt && !validPassword && tr('请填写有效的 SMB 密码。')}>
          <Password value={password} onChange={setPassword} autoComplete="new-password" />
        </FormRow>
      </form>
    </Dialog>
  );
}

export function Accounts({ icon, resource, accountCall = sambaCall, maxBytes = 1024 }) {
  const [editing, edit] = useState(null);
  const { confirm } = useFeedback(),
    action = useAction();
  const remove = async (name) => {
    if (
      await confirm({
        title: msg('移除 {0} 的 SMB 访问？', name),
        body: msg('此账户将无法再通过 SMB 登录。本地文件及其所有权会保留。'),
        action: msg('移除访问'),
        danger: true,
      })
    )
      action.run(async () => {
        await accountCall('remove', { name });
        resource.refresh();
      }, msg('已移除 SMB 访问。'));
  };
  return (
    <Tile icon={icon} title={tr('SMB 账户')} side={<Refresh resource={resource} />}>
      <Resource resource={resource}>
        {({ users, canCreateLocal }) => (
          <>
            <Toolbar>
              <Button onClick={() => edit('')}>{tr('添加 SMB 账户')}</Button>
              {!canCreateLocal && (
                <a className="sbtn" href="#/software/available?q=shadow-useradd">
                  {tr('安装本地用户工具')}
                </a>
              )}
            </Toolbar>
            <DataTable
              rows={users.map((name) => ({ name }))}
              rowKey={(r) => r.name}
              cols={[['name', '用户名']]}
              actions={({ name }) => [
                { icon: IconKey, label: tr('更改 SMB 密码'), onClick: () => edit(name) },
                {
                  icon: IconTrash,
                  label: tr('移除访问'),
                  danger: true,
                  disabled: action.busy,
                  onClick: () => remove(name),
                },
              ]}
            />
          </>
        )}
      </Resource>
      {editing !== null && (
        <AccountDialog accountCall={accountCall} maxBytes={maxBytes} account={editing} close={() => edit(null)} refresh={resource.refresh} />
      )}
    </Tile>
  );
}

function Shares({ icon, interfaces, mounts, users }) {
  const form = useUciForm(['samba4'], { page: 'samba', validate: validateSamba });
  if (form.error || !form.draft)
    return (
      <Tile icon={icon} title={tr('共享目录')}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  const shares = form.sections('samba4', 'sambashare');
  const settings = form.sections('samba4', 'samba').map(prepareSettings);
  const host = shareHost(
    form.base.samba4.find((r) => r['.type'] === 'samba'),
    interfaces,
  );
  const macos = settings[0]?.macos === '1';
  const address = (row) => {
    const saved = form.base.samba4.find((r) => r['.name'] === row['.name']);
    if (!host || !saved?.name || saved.name !== row.name) return null;
    const url = 'smb://' + host + '/' + encodeURIComponent(saved.name);
    return (
      <a className="service-link" href={url} onClick={(event) => event.stopPropagation()}>
        {url}
      </a>
    );
  };
  return (
    <>
      <Single
        form={form}
        config="samba4"
        type="samba"
        icon={icon}
        title={tr('共享服务设置')}
        rows={settings}
        defs={sambaSettings}
        options={{ interface: interfaces.map((net) => net.interface) }}
      />
      <SectionTable
        form={form}
        config="samba4"
        type="sambashare"
        icon={icon}
        title={tr('共享目录')}
        defs={macos ? [...shareFields, ...timeMachineFields] : shareFields}
        cols={[
          ['name', '共享名称'],
          ['path', '目录路径'],
          [
            'read_only',
            '访问方式',
            { render: (r) => ((prepareShare(r).read_only ?? 'yes') === 'yes' ? tr('只读') : tr('可读写')) },
          ],
          ['$address', '连接地址', { render: (row) => address(row) || '—' }],
        ]}
        defaults={shareDefaults}
        options={{ path: mounts, users }}
        prepare={prepareShare}
        validate={(row) => shareIssues(row, shares)}
        extraEditor={(row, _set, tab) => {
          const link = tab === 'general' && address(row);
          return link ? <FormRow label={tr('连接地址')}>{link}</FormRow> : null;
        }}
        commit={(original, row) =>
          saveRow(form, 'samba4', 'sambashare', original, shareChanges(original, row))
        }
        removeHint={tr('保存并应用后将停止共享此目录，目录中的文件会保留。')}
      />
      <SaveBar form={form} />
    </>
  );
}

async function readSettings() {
  const [status, network, mounts] = await Promise.all([
    sambaCall('status'),
    call('network.interface', 'dump').catch(() => ({})),
    readFile('/proc/mounts').catch(() => ''),
  ]);
  const paths = (mounts || '')
    .trim()
    .split('\n')
    .map((line) => line.split(/\s+/)[1])
    .filter((path) => /^\/(?:mnt|media|srv)\//.test(path))
    .map((path) => path.replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8))));
  return { ...status, interfaces: network.interface || [], mounts: [...new Set(paths)] };
}

export default function Samba({ icon }) {
  const settings = useResource('samba/settings', readSettings);
  const accounts = useResource('samba/accounts', () => sambaCall('accounts'));
  return (
    <>
      {settings.error || !settings.data || settings.data.custom ? (
        <Tile icon={icon} title={tr('共享服务设置')} side={<Refresh resource={settings} />}>
          <Resource resource={settings}>
            {() => (
              <p className="tile__note">
                {tr(
                  'Samba 正在使用自定义的 /etc/samba/smb.conf。使用 OpenWrt 生成的配置后，可在此编辑共享目录。',
                )}
              </p>
            )}
          </Resource>
        </Tile>
      ) : (
        <Shares icon={icon} {...settings.data} users={accounts.data?.users || []} />
      )}
      <Accounts icon={icon} resource={accounts} />
    </>
  );
}
