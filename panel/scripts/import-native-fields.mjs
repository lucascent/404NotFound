// Extract field names and types, never example passwords or addresses, from the release configuration templates.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
const [frp, suricata] = process.argv.slice(2);
const result = {};
function add(schema, path, key, kind) {
  (schema[path] ||= {})[key] = kind;
}
for (const name of ['frpc', 'frps']) {
  let prefix = [];
  const schema = (result[name + '-native'] = {});
  const source = readFileSync(join(frp, 'conf', name + '_full_example.toml'), 'utf8');
  for (const line of source.split('\n')) {
    const table = /^\s*#?\s*\[\[?([\w.-]+)\]\]?\s*$/.exec(line);
    if (table) {
      prefix = [];
      for (const key of table[1].split('.')) {
        const list = line.includes('[[');
        add(schema, prefix.join('.'), key, list ? '列表' : '对象');
        prefix.push(key);
        if (list) prefix.push('*');
      }
      continue;
    }
    const item = /^\s*#?\s*([\w.-]+)\s*=\s*(.+)/.exec(line);
    if (!item) continue;
    const keys = item[1].split('.'),
      base = [...prefix];
    for (const key of keys.slice(0, -1)) {
      add(schema, base.join('.'), key, '对象');
      base.push(key);
    }
    const raw = item[2].trim();
    add(
      schema,
      base.join('.'),
      keys.at(-1),
      raw.startsWith('[')
        ? '列表'
        : raw.startsWith('{')
          ? '对象'
          : /^(false|true)/.test(raw)
            ? '开关'
            : /^-?[\d]/.test(raw)
              ? '数字'
              : '文本',
    );
  }
}
const suri = (result['suri-yaml'] = {});
function walk(value, path) {
  if (Array.isArray(value)) {
    for (const item of value) walk(item, [...path, '*']);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    add(
      suri,
      path.join('.'),
      key,
      Array.isArray(item)
        ? '列表'
        : item && typeof item === 'object'
          ? '对象'
          : typeof item === 'boolean'
            ? '开关'
            : typeof item === 'number'
              ? '数字'
              : '文本',
    );
    walk(item, [...path, key]);
  }
}
const template = readFileSync(join(suricata, 'suricata.yaml.in'), 'utf8').replace(
  /@[A-Za-z][\w]*@/g,
  'default',
);
walk(parse(template, { uniqueKeys: false, logLevel: 'silent' }), []);
writeFileSync(
  new URL('../src/data/native-fields.json', import.meta.url),
  JSON.stringify(result, null, 1) + '\n',
);
