// Extract the controls from the LuCI revision pinned in feeds.conf.default.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formImporter } from './luci-forms.mjs';

const root = process.argv[2];
const apps = ['sqm', 'mwan3', 'lldpd'];
const path = (app) => 'applications/luci-app-' + app;
const { extract, schemas } = formImporter(root, [
  'modules/luci-base/po/zh_Hans/base.po',
  ...apps.map((app) => path(app) + '/po/zh_Hans/' + app + '.po'),
]);
function view(app, section, file) {
  const source = join(root, path(app), 'htdocs/luci-static/resources/view', file + '.js');
  extract(source, app, section, 4, readFileSync(source, 'utf8'));
}
view('sqm', 'queue', 'network/sqm');
for (const section of ['globals', 'interface', 'member', 'policy', 'rule'])
  view('mwan3', section, 'mwan3/network/' + section);
view('lldpd', 'lldpd', 'lldpd/config');

// LuCI's location/TLV editors synthesize one stored option each. Its enabled
// control invokes rc directly. These are handled by the panel's own controls.
for (const [group, defs] of Object.entries(schemas)) {
  schemas[group] = defs.filter(
    (f) => !f.key.startsWith('_') && !(group === 'lldpd.lldpd' && f.key === 'enabled'),
  );
}
const json = Object.entries(schemas).map(
  ([key, fields]) =>
    '  ' +
    JSON.stringify(key) +
    ': [\n' +
    fields.map((f) => '    ' + JSON.stringify(f)).join(',\n') +
    '\n  ]',
);
writeFileSync(
  new URL('../src/data/network-plugin-options.json', import.meta.url),
  '{\n' + json.join(',\n') + '\n}\n',
);
