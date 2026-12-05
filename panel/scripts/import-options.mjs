// Import the static form declarations and Simplified Chinese text from the pinned LuCI sources.
// Run with node scripts/import-options.mjs /path/to/luci. No upstream JavaScript is executed.
import { writeFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { formImporter } from './luci-forms.mjs';

const root = process.argv[2];
if (!root) throw new Error('Pass the LuCI 75a306df checkout as the first argument.');
const resources = (name) => join(root, 'modules/luci-' + name, 'htdocs/luci-static/resources');
const { schemas, extract } = formImporter(root, [
  'modules/luci-base/po/zh_Hans/base.po',
  'applications/luci-app-firewall/po/zh_Hans/firewall.po',
]);
const network = resources('mod-network'),
  system = resources('mod-system'),
  base = resources('base');
for (const f of ['dhcp', 'dns', 'interfaces', 'wireless', 'switch']) {
  const groups = {
    interfaces: ['interface', 'interface'],
    wireless: ['radio', 'wifi-device'],
    switch: ['sw', 'switch'],
  };
  extract(join(network, 'view/network', f + '.js'), ...(groups[f] || [f, 'dnsmasq']));
}
for (const family of [4, 6]) extract(join(network, 'view/network/routes.js'), 'routing', 'route', family);
extract(join(network, 'tools/network.js'), 'device', 'device');
for (const f of ['zones', 'forwards', 'rules', 'snats', 'ipsets'])
  extract(
    join(root, 'applications/luci-app-firewall/htdocs/luci-static/resources/view/firewall', f + '.js'),
    'firewall',
    f,
  );
for (const f of ['mounts', 'leds', 'uhttpd', 'dropbear'])
  extract(join(system, 'view/system', f + '.js'), f, f);
for (const name of readdirSync(join(system, 'view/system/led-trigger')))
  extract(join(system, 'view/system/led-trigger', name), 'leds', 'led');
for (const [folder, files] of [
  [join(base, 'protocol'), ['static', 'dhcp', 'none']],
  [join(root, 'protocols/luci-proto-ipv6/htdocs/luci-static/resources/protocol'), ['dhcpv6']],
  [join(root, 'protocols/luci-proto-ppp/htdocs/luci-static/resources/protocol'), ['ppp', 'pppoe']],
]) {
  for (const f of files) extract(join(folder, f + '.js'), 'protocol', f);
}
const output = {};
for (const [group, fields] of Object.entries(schemas)) {
  output[group] = fields.filter(
    (f) =>
      !f.key.startsWith('_') ||
      f.ucioption ||
      [
        '_direct',
        '_zone',
        '_net_device',
        '_freq',
        '_wpa_key',
        '_key',
        '_offloading',
        '_forwarding',
        '_ra_pio_flags',
      ].includes(f.key),
  );
}
const json =
  '{\n' +
  Object.entries(output)
    .map(
      ([group, fields]) =>
        '  ' +
        JSON.stringify(group) +
        ': [\n' +
        fields.map((f) => '    ' + JSON.stringify(f)).join(',\n') +
        '\n  ]',
    )
    .join(',\n') +
  '\n}\n';
writeFileSync(new URL('../src/data/form-options.json', import.meta.url), json);
console.log(
  Object.entries(output)
    .map(([k, v]) => k + ' ' + v.length)
    .join(', '),
);
