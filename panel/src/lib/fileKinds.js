// What the file browser says about a path: where a typed address leads, what kind of file an
// entry is (its glyph, tint and label), and what the well-known OpenWrt places are for.
// Text here is the Chinese source string; the page passes it through tr().

// A typed address, read against the folder on screen: absolute or relative, `.` and `..`,
// doubled slashes and `~` (root's home) all resolve to one clean absolute path.
export function resolvePath(input, base = '/') {
  let text = String(input ?? '').trim();
  if (!text) return null;
  if (text === '~' || text.startsWith('~/')) text = '/root' + text.slice(1);
  const parts = text.startsWith('/') ? [] : base.split('/').filter(Boolean);
  for (const seg of text.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}
export const within = (path, root) => root === '/' || path === root || path.startsWith(root + '/');
export const parentOf = (path) => path.slice(0, path.lastIndexOf('/')) || '/';
export const joinPath = (dir, name) => (dir === '/' ? '' : dir) + '/' + name;
export const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1) || '/';

// The address bar's segments, from `root` (one segment, however deep it is) down to `path`.
export function crumbs(path, root = '/') {
  const out = [{ name: root, path: root, home: true }];
  const rest = path.slice(root === '/' ? 1 : root.length).split('/').filter(Boolean);
  let at = root;
  for (const name of rest) out.push({ name, path: (at = joinPath(at, name)) });
  return out;
}

// rpcd names a symbolic link `symlink`; older code and the mock say `link`.
export const isLink = (type) => type === 'symlink' || type === 'link';

export function permissions(mode) {
  if (typeof mode !== 'number') return '';
  return [6, 3, 0].map((s) => ['r', 'w', 'x'].map((c, i) => (mode >> s) & (4 >> i) ? c : '-').join('')).join('');
}

// Kinds: glyph (the icon the page draws), hue (oklch; null = the glass's own grey) and label.
export const KINDS = {
  folder: { glyph: 'folder', hue: 78, label: '文件夹' },
  link: { glyph: 'link', hue: null, label: '链接' },
  config: { glyph: 'config', hue: 172, label: '配置' },
  script: { glyph: 'code', hue: 300, label: '脚本' },
  web: { glyph: 'code', hue: 262, label: '网页' },
  text: { glyph: 'text', hue: 240, label: '文本' },
  log: { glyph: 'text', hue: 215, label: '日志' },
  archive: { glyph: 'zip', hue: 45, label: '压缩包' },
  package: { glyph: 'package', hue: 45, label: '软件包' },
  firmware: { glyph: 'zip', hue: 22, label: '固件镜像' },
  image: { glyph: 'image', hue: 340, label: '图片' },
  key: { glyph: 'key', hue: 118, label: '证书密钥' },
  file: { glyph: 'file', hue: null, label: '文件' },
  block: { glyph: 'disk', hue: null, label: '块设备' },
  char: { glyph: 'device', hue: null, label: '字符设备' },
  fifo: { glyph: 'device', hue: null, label: '管道' },
  socket: { glyph: 'device', hue: null, label: '套接字' },
};
const EXTENSIONS = {
  config: 'conf cfg ini yml yaml json toml xml rules',
  script: 'sh ash lua uc js py pl',
  web: 'html htm css',
  text: 'txt md csv list lst leases',
  log: 'log',
  archive: 'gz tgz tar zip xz bz2 zst 7z',
  package: 'ipk apk',
  firmware: 'bin img itb trx',
  image: 'png jpg jpeg gif svg webp ico',
  key: 'pem crt cer key pub der p12 csr',
};
const byExtension = new Map(
  Object.entries(EXTENSIONS).flatMap(([kind, list]) => list.split(' ').map((ext) => [ext, kind])),
);
export function kindOf(entry, path) {
  if (entry.type === 'directory') return 'folder';
  if (isLink(entry.type)) return 'link';
  if (KINDS[entry.type] && entry.type !== 'file') return entry.type;
  const dot = entry.name.lastIndexOf('.');
  const ext = dot > 0 ? entry.name.slice(dot + 1).toLowerCase() : '';
  if (byExtension.has(ext)) return byExtension.get(ext);
  const dir = parentOf(path);
  if (dir === '/etc/config') return 'config';
  if (dir === '/etc/init.d' || dir === '/etc/uci-defaults' || dir.startsWith('/etc/hotplug.d')) return 'script';
  if (dir === '/var/log' || dir === '/tmp/log') return 'log';
  return 'file';
}

// What the places every OpenWrt router has are for. `tag` marks the ones that aren't ordinary
// storage, next to the name.
const NOTES = {
  '/bin': ['基础命令'],
  '/boot': ['引导分区'],
  '/dev': ['设备节点', '虚拟'],
  '/etc': ['系统配置'],
  '/etc/config': ['UCI 配置，面板的设置都存在这里'],
  '/etc/init.d': ['服务启动脚本'],
  '/etc/rc.d': ['开机自启动的服务'],
  '/etc/uci-defaults': ['首次启动时运行一次的脚本'],
  '/etc/crontabs': ['计划任务'],
  '/etc/dropbear': ['SSH 密钥'],
  '/etc/apk': ['软件源与签名'],
  '/etc/opkg': ['软件源与签名'],
  '/etc/ssl': ['证书'],
  '/etc/hotplug.d': ['插拔事件脚本'],
  '/etc/rc.local': ['开机最后运行的命令'],
  '/etc/passwd': ['系统账户'],
  '/etc/shadow': ['账户密码'],
  '/etc/banner': ['SSH 登录时的欢迎语'],
  '/etc/sysupgrade.conf': ['升级固件时保留的文件'],
  '/etc/hosts': ['本机的主机名解析'],
  '/etc/profile': ['Shell 环境'],
  '/etc/config/network': ['网络接口'],
  '/etc/config/wireless': ['无线'],
  '/etc/config/dhcp': ['DHCP 与 DNS'],
  '/etc/config/firewall': ['防火墙'],
  '/etc/config/system': ['系统设置'],
  '/etc/config/dropbear': ['SSH 服务'],
  '/etc/config/uhttpd': ['Web 服务器'],
  '/etc/config/rpcd': ['面板登录与权限'],
  '/lib': ['系统库'],
  '/lib/modules': ['内核模块'],
  '/mnt': ['外部存储挂载点'],
  '/overlay': ['可写层，你的改动都存在这里'],
  '/proc': ['内核运行信息', '虚拟'],
  '/rom': ['出厂固件', '只读'],
  '/root': ['管理员主目录'],
  '/sbin': ['系统命令'],
  '/sys': ['内核设备信息', '虚拟'],
  '/tmp': ['内存盘，重启后清空', '内存'],
  '/usr': ['程序与资源'],
  '/var': ['运行时数据，实际在 /tmp', '内存'],
  '/var/log': ['日志'],
  '/www': ['网页面板文件'],
};
export const noteOf = (path) => NOTES[path] ?? [];

// Places whose loss can stop the router starting or let nobody sign in: deleting them asks twice.
const CRITICAL = new Set([
  '/bin', '/boot', '/dev', '/etc', '/lib', '/overlay', '/proc', '/rom', '/sbin', '/sys', '/usr', '/www',
  '/etc/config', '/etc/init.d', '/etc/rc.d', '/etc/passwd', '/etc/shadow', '/etc/group',
]);
export const isCritical = (path) => CRITICAL.has(path) || parentOf(path) === '/etc/config';
