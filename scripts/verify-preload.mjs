import { readFileSync } from 'node:fs';

// Some services share a panel entry or are built into the main panel.
// These are their separate device-side programs and plugin runtimes.
const profile = readFileSync(new URL('../firmware/overlay/include/panel-preload.tsv', import.meta.url), 'utf8');
const required = new Set();
for (const row of profile.split('\n')) {
  if (!row || row.startsWith('#')) continue;
  const [id, packages, services, extra] = row.split('|');
  if (!id || !packages || services === undefined || extra !== undefined)
    throw new Error('固件预装清单格式错误：' + id);
  for (const pkg of packages.split(' ')) required.add(pkg);
}

const [configPath, manifestPath] = process.argv.slice(2);
if (!configPath || configPath === '--manifest' && !manifestPath)
  throw new Error('用法：node scripts/verify-preload.mjs 固件.config [镜像.manifest]，或 --manifest 镜像.manifest');

function check(label, present) {
  const missing = [...required].filter(name => !present.has(name));
  const conflicts = ['dnsmasq', 'luci-base', 'mtr-nojson'].filter(name => present.has(name));
  if (missing.length) throw new Error(label + ' 缺少预装包：' + missing.join('、'));
  if (conflicts.length) throw new Error(label + ' 同时包含冲突的软件包：' + conflicts.join('、'));
  console.log(label + ' 已核对 ' + required.size + ' 个插件及配套组件。');
}

if (configPath !== '--manifest') {
  const config = readFileSync(configPath, 'utf8');
  if (!/^CONFIG_TARGET_(x86_64|armsr_armv8)_DEVICE_generic=y$/m.test(config))
    throw new Error('请选择 x86/64 generic 或 armsr/armv8 generic 的构建配置。');
  const selected = new Set([...config.matchAll(/^CONFIG_PACKAGE_(.+)=y$/gm)].map(match => match[1]));
  check('构建配置', selected);
}
if (manifestPath) {
  const lines = readFileSync(manifestPath, 'utf8').trim().split(/\r?\n/);
  check('固件镜像', new Set(lines.map(line => line.trim().split(/\s+/)[0])));
}
