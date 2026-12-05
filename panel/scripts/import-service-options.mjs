// Usage: node scripts/import-service-options.mjs <pinned LuCI> <Internet Detector checkout> <frp source> <flent source>
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formImporter } from './luci-forms.mjs';

const [luci, detector, frp, flent] = process.argv.slice(2);
const read = (path) => readFileSync(path, 'utf8');
const apps = ['ddns', 'banip', 'frpc', 'frps', 'adguardhome', 'ttyd'];
const base = (name) => 'applications/luci-app-' + name;
const { schemas, extract, trans } = formImporter(luci, [
  'modules/luci-base/po/zh_Hans/base.po',
  ...apps
    .map((name) => base(name) + '/po/zh_Hans/' + name + '.po')
    .filter((path) => existsSync(join(luci, path))),
]);
for (const [name, main, file] of [
  ['ddns', 'service', 'ddns/overview'],
  ['banip', 'banip', 'banip/overview'],
  ['adguardhome', 'adguardhome', 'adguardhome/config'],
  ['ttyd', 'ttyd', 'ttyd/config'],
])
  extract(join(luci, base(name), 'htdocs/luci-static/resources/view', file + '.js'), name, main);
const idView = join(
  detector,
  'luci-app-internet-detector/htdocs/luci-static/resources/view/internet-detector.js',
);
const detectorView = read(idView);
extract(idView, 'internet-detector', 'instance', 4, detectorView);
// The LED module stores a fixed group of indexed keys per LED on the same instance.
const ledFields = [
  ...detectorView.matchAll(
    /ss\.taboption\('led' \+ i \+ '_tab',\s*(?:form|widgets)\.(\w+),\s*'mod_led_control_led' \+ i \+ '([^']+)',\s*_\(['"]([^'"]+)/g,
  ),
];
for (const [, kind, key, title] of ledFields)
  for (let i = 1; i <= 3; i++)
    schemas['internet-detector.instance'].push({
      key: 'mod_led_control_led' + i + key,
      kind,
      title: 'LED ' + i + ' · ' + (trans.get(title) || title),
      ...(trans.has(title) && { titleEn: 'LED ' + i + ' · ' + title }),
      tab: 'led_control',
    });
const frpKinds = {};
const booleanKeys = new Set();
for (const file of ['client', 'server', 'proxy', 'visitor', 'auth']) {
  const path = file === 'auth' ? 'pkg/auth/legacy/legacy.go' : 'pkg/config/legacy/' + file + '.go';
  for (const [, type, key] of read(join(frp, path)).matchAll(/\w+\s+(\S+)\s+`ini:"([a-z][a-z_0-9]*)"/g)) {
    if (file === 'server' && ['name', 'addr', 'path', 'ops'].includes(key)) continue;
    if (type === 'bool') booleanKeys.add(key);
    (frpKinds[file] ||= new Set()).add(key);
  }
}
for (const name of ['frpc', 'frps']) {
  const view = read(join(luci, base(name), 'htdocs/luci-static/resources/view/' + name + '.js'));
  const labels = new Map(
    [...view.matchAll(/\[(?:form|widgets)\.(\w+), '([^']+)', _\('([^']+)'\)/g)].map(
      ([, kind, key, label]) => [
        key,
        { kind, title: trans.get(label) || label, ...(trans.has(label) && { titleEn: label }) },
      ],
    ),
  );
  const source = read(join(frp, 'conf/legacy/' + name + '_legacy_full.ini'));
  let section;
  const keys = {
    common: new Set([...frpKinds[name === 'frpc' ? 'client' : 'server'], ...frpKinds.auth]),
    rule: new Set(name === 'frpc' ? [...frpKinds.proxy, ...frpKinds.visitor] : []),
  };
  for (const line of source.split('\n')) {
    if (/^\[/.test(line)) section = line === '[common]' ? 'common' : 'rule';
    const key = /^\s*#?\s*([a-z][a-z_0-9]+)\s*=/.exec(line)?.[1];
    if (section && key) keys[section].add(key);
  }
  for (const [part, names] of Object.entries(keys))
    schemas[name + '.' + part] = [...names].map((key) => {
      const f = labels.get(key) || { title: key, kind: 'Value' };
      const flag = booleanKeys.has(key);
      return {
        key,
        title: f.title,
        ...(f.titleEn && { titleEn: f.titleEn }),
        kind: flag ? 'Flag' : 'Value',
        tab: /oidc|auth|token|tls|cert|pwd|secret/.test(key)
          ? '认证与加密'
          : /log|admin|dashboard|prometheus/.test(key)
            ? '管理与日志'
            : /plugin|health_check/.test(key)
              ? '插件与健康检查'
              : '连接与转发',
        ...(flag && { enabled: 'true', disabled: 'false' }),
        ...(/secret|passwd|password|_pwd|^token$|^sk$|_key$/.test(key) && { password: true }),
      };
    });
}
const output = {};
for (const [group, fields] of Object.entries(schemas)) {
  const keep = fields.filter(
    (f) =>
      !(group === 'ddns.service' && f.key === 'name') &&
      !f.key.startsWith('_') &&
      !['SectionValue', 'DummyValue', 'Button'].includes(f.kind),
  );
  if (!keep.length) continue;
  const keys = new Set(keep.map((f) => f.key));
  output[group] = keep.map((f) => {
    const { hint, hintEn, rmempty, depends, ...rest } = f;
    // Dynamic upstream selectors can accept names not known at build time.
    if (['FileUpload', 'CBISectionSelect', 'DeviceSelect', 'NetworkSelect'].includes(rest.kind))
      rest.kind = 'Value';
    if (/pass(word)?|secret|token|credential/.test(f.key)) rest.password = true;
    const usable = depends?.filter((d) => Object.keys(d).every((key) => keys.has(key)));
    return { ...rest, ...(usable?.length === depends?.length && usable?.length && { depends: usable }) };
  });
}
const target = (file) => new URL('../src/data/' + file + '.json', import.meta.url);
writeFileSync(
  target('service-options'),
  '{\n' +
    Object.entries(output)
      .map(
        ([key, defs]) =>
          '  ' +
          JSON.stringify(key) +
          ': [\n' +
          defs.map((f) => '    ' + JSON.stringify(f)).join(',\n') +
          '\n  ]',
      )
      .join(',\n') +
    '\n}\n',
);
const tests = readdirSync(join(flent, 'flent/tests'))
  .filter((s) => s.endsWith('.conf'))
  .map((s) => s.slice(0, -5))
  .sort();
writeFileSync(target('flent-tests'), JSON.stringify(tests, null, 2) + '\n');
