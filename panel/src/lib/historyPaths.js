import { serviceFiles } from './serviceFiles.js';

// This same catalog is staged into the router package for first boot and later captures.
export const historyTextPaths = [...new Set([
  '/etc/rc.local', '/etc/crontabs/root', '/etc/sysupgrade.conf', '/etc/dropbear/authorized_keys',
  '/etc/modules.conf', '/etc/ksmbd/ksmbd.conf.template', '/etc/cloudflared/config.yml',
  '/etc/apk/repositories', '/etc/apk/repositories.d/distfeeds.list', '/etc/apk/repositories.d/customfeeds.list',
  '/etc/openwrt-panel/frpc.previous', '/etc/openwrt-panel/frps.previous',
  ...Object.values(serviceFiles).flat().map(([, , path]) => path),
])].sort();

const fixed = new Set(historyTextPaths);
const dynamic = [
  /^\/etc\/apk\/keys\/[\w+-][\w.+-]*\.pem$/,
  /^\/etc\/openwrt-panel\/wifi\/[a-f0-9]{32}\.pem$/,
  /^\/etc\/openwrt-panel\/ddns\/\w{1,80}-(?:update|ip)\.sh$/,
  /^\/etc\/internet-detector\/(?:up|down|regular|public-ip)-script\.\w{1,80}$/,
  /^\/etc\/cloudflared\/[\w-][\w.-]*\.(?:ya?ml|json|pem|crt|key)$/,
];
export function isHistoryPath(path) {
  if (typeof path !== 'string') return false;
  if (!path.startsWith('/etc/config/')) return fixed.has(path) || dynamic.some(rule => rule.test(path));
  const name = path.slice('/etc/config/'.length);
  return name.length > 0 && new TextEncoder().encode(name).length <= 255 && name !== '.' && name !== '..'
    && !/[\x00-\x1f\x7f/]/.test(name) && !/^\.[A-Za-z0-9_][A-Za-z0-9_-]*\.uci-[A-Za-z0-9]{6}$/.test(name)
    && !/^\.panel-history-[a-f0-9]{32}$/.test(name);
}
