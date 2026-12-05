import { tr } from '../i18n/language.js';
import { field } from './formSchema.js';
import { call } from './ubus.js';

const shareFlag = (key, title, initial, extra) =>
  field(key, title, 'Flag', { enabled: 'yes', disabled: 'no', default: initial, ...extra });
export const sambaSettings = [
  field('interface', '监听接口', 'Value', {
    placeholder: 'lan',
    hint: '留空使用 lan，多个接口用空格分隔。',
  }),
  field('workgroup', '工作组', 'Value', { placeholder: 'WORKGROUP' }),
  field('description', '服务器说明', 'Value', { placeholder: 'Samba on OpenWrt' }),
  field('macos', 'macOS 兼容共享', 'Flag'),
  field('disable_async_io', '使用同步 I/O', 'Flag', { hint: '适用于内核无法提供异步文件读写的设备。' }),
];

export const shareDefaults = { read_only: 'yes', guest_ok: 'no', browseable: 'yes' };
export const shareFields = [
  field('name', '共享名称', 'Value', { rmempty: false }),
  field('path', '目录路径', 'Value', {
    rmempty: false,
    placeholder: '/mnt/data',
    hint: '填写路由器上已有的目录。',
  }),
  shareFlag('read_only', '只读', true),
  shareFlag('browseable', '网络中可见', true),
  shareFlag('guest_ok', '允许访客', false),
  field('users', '允许的用户', 'Value', {
    hint: '多个 SMB 账户用空格分隔。留空时由访客设置和文件系统权限决定。',
  }),
  shareFlag('guest_only', '仅限访客', false, { tab: 'advanced', depends: [{ guest_ok: 'yes' }] }),
  shareFlag('inherit_owner', '继承所有者', false, { tab: 'advanced' }),
  field('create_mask', '新文件权限掩码', 'Value', { tab: 'advanced', placeholder: '0644' }),
  field('dir_mask', '新目录权限掩码', 'Value', { tab: 'advanced', placeholder: '0755' }),
];
export const timeMachineFields = [
  field('timemachine', 'Time Machine 备份', 'Flag', { tab: 'advanced' }),
  field('timemachine_maxsize', '备份容量上限（GB）', 'Value', {
    tab: 'advanced',
    datatype: 'uinteger',
    depends: [{ timemachine: '1' }],
  }),
];

const yes = (value) => ['yes', '1', 'true', 'on'].includes(String(value).toLowerCase());
export function prepareSettings(row) {
  const result = { ...row };
  for (const key of ['macos', 'disable_async_io'])
    if (row[key] != null) result[key] = yes(row[key]) ? '1' : '0';
  return result;
}
export function prepareShare(row) {
  const result = { ...row };
  for (const f of shareFields)
    if (f.kind === 'Flag' && row[f.key] != null) result[f.key] = yes(row[f.key]) ? 'yes' : 'no';
  // The init script emits writeable after read only, so the legacy option takes precedence.
  if (row.writeable) result.read_only = yes(row.writeable) ? 'no' : 'yes';
  if (row.timemachine != null) result.timemachine = yes(row.timemachine) ? '1' : '0';
  return result;
}
export function shareChanges(original, edited) {
  if (!original) return edited;
  const initial = prepareShare(original);
  const result = { ...original };
  for (const key of Object.keys(edited)) if (edited[key] !== initial[key]) result[key] = edited[key];
  if (edited.read_only !== initial.read_only) delete result.writeable;
  return result;
}

export function shareIssues(row, rows) {
  const errors = {};
  const name = row.name || '',
    path = row.path || '';
  if (
    !name ||
    name.trim() !== name ||
    /[\u0000-\u001f\u007f\\/:*?"<>|[\]%]/u.test(name) ||
    /^(?:\.{1,2}|global|homes|printers|ipc\$|print\$)$/i.test(name)
  )
    errors.name = tr('请填写有效的共享名称。');
  else if (rows.some((s) => s['.name'] !== row['.name'] && s.name?.toLowerCase() === name.toLowerCase()))
    errors.name = tr('此共享名称已被使用。');
  if (
    !path.startsWith('/') ||
    /[\u0000-\u001f\u007f]/.test(path) ||
    path.split('/').includes('..') ||
    path.endsWith('\\')
  )
    errors.path = tr('请填写目录的绝对路径。');
  for (const key of ['create_mask', 'dir_mask'])
    if (row[key] && !/^[0-7]{3,4}$/.test(row[key])) errors[key] = tr('请填写三位或四位八进制权限。');
  if (/[\r\n\u0000]/.test(row.users || '')) errors.users = tr('请将所有用户名写在同一行。');
  return errors;
}

export function validateSamba(draft, base) {
  const errors = {};
  const shares = draft.samba4.filter((r) => r['.type'] === 'sambashare');
  for (const row of draft.samba4) {
    const before = base?.samba4.find((s) => s['.name'] === row['.name']);
    if (JSON.stringify(before) === JSON.stringify(row)) continue;
    const issues = row['.type'] === 'sambashare' ? shareIssues(row, shares) : {};
    if (row['.type'] === 'samba') {
      const interfaces = [row.interface || ''].flat().join(' ');
      if (!/^[a-zA-Z0-9_ -]*$/.test(interfaces))
        issues.interface = tr('请填写逻辑接口名，多个接口用空格分隔。');
      for (const key of ['workgroup', 'description'])
        if (/[\\#&\u0000-\u001f\u007f]/.test(row[key] || ''))
          issues[key] = tr('此值含有配置模板无法使用的字符。');
    }
    for (const [key, issue] of Object.entries(issues))
      errors[['samba4', row['.name'], key].join('/')] = issue;
  }
  return errors;
}

export function shareHost(setting, interfaces) {
  const selected = String([setting?.interface || 'lan'].flat().join(' ')).split(/\s+/);
  for (const name of selected) {
    const net = interfaces.find((item) => item.interface === name && item.up);
    const address = net?.['ipv4-address']?.[0]?.address || net?.['ipv6-address']?.[0]?.address;
    if (address) return address.includes(':') ? '[' + address + ']' : address;
  }
  return '';
}

const messages = {
  missing: '请先安装 samba4-server。',
  name: '新账户名可用小写字母、数字、下划线、点和短横线，最多 32 个字符，以字母或下划线开头。',
  password: '请填写有效的 SMB 密码。',
  exists: '此 SMB 账户已存在。',
  unknown: '此 SMB 账户已不存在，请刷新。',
  reserved: '此名称属于系统账户，请换一个名称。',
  useradd: '创建新的本地身份需要安装 shadow-useradd。',
  local: '创建本地身份失败，请检查名称是否与现有用户组冲突。',
  busy: '账户数据库暂时繁忙，请重试。',
  passdb: '无法读写 Samba 账户数据库，请检查服务配置后重试。',
};
export async function sambaCall(method, args = {}, backend = 'panel.samba') {
  const result = await call(backend, method, args);
  if (backend === 'panel.ksmbd' && ['missing','passdb'].includes(result.error)) throw new Error(tr('无法访问 ksmbd 账户数据库。'));
  if (result.error) throw new Error(tr(messages[result.error] || messages.passdb));
  return result;
}

export const ksmbdCall = (method, args) => sambaCall(method, args, 'panel.ksmbd');
