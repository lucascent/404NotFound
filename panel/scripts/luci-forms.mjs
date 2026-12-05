import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAst } from 'rolldown/parseAst';

export function formImporter(root, translations) {
  const trans = new Map();
  for (const path of translations) {
    const po = readFileSync(join(root, path), 'utf8');
    for (const block of po.split(/\n\s*\n/)) {
      const entry = {};
      let key;
      for (const line of block.split('\n')) {
        const match = /^(msgid|msgstr) (".*")$/.exec(line);
        if (match) {
          key = match[1];
          entry[key] = JSON.parse(match[2]);
        } else if (key && line.startsWith('"')) entry[key] += JSON.parse(line);
      }
      if (entry.msgid && entry.msgstr) trans.set(entry.msgid, entry.msgstr);
    }
  }
  const clean = (s) =>
    String(s ?? '')
      .replace(/<[^>]+>/g, '')
      .replaceAll('&amp;', '&')
      .replaceAll('&nbsp;', ' ')
      .trim();
  const schemas = {};
  function extract(path, namespace, initialSection, family = 4, sourceText) {
    const source = 'function upstream(){\n' + (sourceText ?? readFileSync(path, 'utf8')) + '\n}';
    const program = parseAst(source);
    const events = [];
    function visit(node) {
      if (!node || typeof node !== 'object') return;
      if (['AssignmentExpression', 'CallExpression', 'VariableDeclarator'].includes(node.type))
        events.push(node);
      for (const v of Object.values(node)) {
        if (Array.isArray(v)) v.forEach(visit);
        else if (v?.type) visit(v);
      }
    }
    visit(program);
    events.sort((a, b) => a.start - b.start);
    const val = (n, english = false) => {
      if (!n) return undefined;
      if (n.type === 'Literal') return n.value;
      if (n.type === 'CallExpression' && n.callee.name === '_') {
        const s = val(n.arguments[0], english);
        return clean(english ? s : trans.get(s) || s);
      }
      if (n.type === 'BinaryExpression' && n.operator === '+') {
        const a = val(n.left, english),
          b = val(n.right, english);
        if (a != null && b != null) return String(a) + b;
      }
      if (n.type === 'ConditionalExpression' && n.test.left?.name === 'family')
        return val(family === 6 ? n.consequent : n.alternate, english);
      if (n.type === 'ObjectExpression') {
        const pairs = n.properties.map((p) => [p.key?.name ?? p.key?.value, val(p.value, english)]);
        if (pairs.every(([k, v]) => k != null && v != null)) return Object.fromEntries(pairs);
      }
      if (n.type === 'ArrayExpression') {
        const a = n.elements.map((el) => val(el, english));
        if (a.every((v) => v != null)) return a;
      }
    };
    const sections = { s: initialSection, ss: initialSection },
      current = {},
      declared = new Map();
    let nested = initialSection;
    for (const e of events) {
      if (
        e.type === 'VariableDeclarator' &&
        !['banip', 'ddns', 'internet-detector', 'adguardhome', 'ttyd'].includes(namespace)
      )
        continue;
      if (e.type === 'AssignmentExpression' || e.type === 'VariableDeclarator') {
        const l = e.left || e.id,
          r = e.right || e.init;
        if (!r) continue;
        const a = r.arguments || [],
          method = r.callee?.property?.name;
        if (l.type === 'Identifier' && method === 'section') {
          sections[l.name] = val(a[0]?.property?.name === 'NamedSection' ? a[2] : a[1]) || initialSection;
        } else if (l.type === 'Identifier' && r.property?.name === 'subsection') sections[l.name] = nested;
        else if (l.type === 'Identifier' && method) declared.set(r.start, l.name);
        if (l.type === 'MemberExpression') {
          const field = current[l.object?.name],
            prop = l.property?.name;
          if (
            !field ||
            ![
              'datatype',
              'placeholder',
              'default',
              'enabled',
              'disabled',
              'rmempty',
              'multiple',
              'password',
              'ucioption',
            ].includes(prop)
          )
            continue;
          let v = val(r);
          if (v == null && r.type === 'MemberExpression' && ['enabled', 'disabled'].includes(r.property.name))
            v = field[r.property.name] ?? (r.property.name === 'enabled' ? '1' : '0');
          if (v != null) field[prop] = v;
          if (prop === 'placeholder' && v != null && val(r, true) !== v) field.placeholderEn = val(r, true);
        }
        continue;
      }
      const method = e.callee.property?.name,
        receiver = e.callee.object?.name,
        a = e.arguments;
      if (e.callee.name === 'add_dependency_permutations') {
        const f = current[a[0]?.name],
          conditions = val(a[1]);
        if (f && conditions) {
          const combinations = Object.entries(conditions).reduce(
            (set, [k, vs]) => set.flatMap((obj) => [].concat(vs).map((v) => ({ ...obj, [k]: v }))),
            [{}],
          );
          (f.depends ??= []).push(...combinations);
        }
        continue;
      }
      if (
        ['option', 'taboption', 'replaceOption', 'addIPOption', 'addMACOption', 'addLocalIPOption'].includes(
          method,
        )
      ) {
        const replace = method === 'replaceOption',
          helper = method?.startsWith('add'),
          skip = replace || helper ? 1 : 0;
        const tabbed = method !== 'option',
          index = skip + Number(tabbed);
        const tab = tabbed ? val(a[skip]) || 'general' : 'general';
        const kind = helper ? 'Value' : a[index]?.property?.name || a[index]?.name;
        const key = val(a[index + Number(!helper)]),
          label = val(a[index + Number(!helper) + 1]);
        const owner = replace || helper ? a[0]?.name : receiver;
        let section = sections[owner] || initialSection;
        if (namespace === 'radio') {
          const pos = source.indexOf("ss.tab('encryption'");
          if (e.start > source.indexOf('const s2 = m2.section')) continue;
          section = e.start < pos ? 'wifi-device' : 'wifi-iface';
        }
        if (namespace === 'device') section = owner === 'ss' ? 'bridge-vlan' : 'device';
        if (namespace === 'interface' && section === '_new_') continue;
        if (kind === 'SectionValue') nested = val(a[index + 3]) || initialSection;
        const variable = declared.get(e.start);
        if (variable) current[variable] = null;
        if (
          !key ||
          typeof key !== 'string' ||
          !kind ||
          ['SectionValue', 'DummyValue', 'Button'].includes(kind)
        )
          continue;
        if (!section || section.startsWith('__')) continue;
        const group = namespace + '.' + section;
        const fields = (schemas[group] ||= []);
        const f = { key, title: clean(label || key), tab, kind };
        const titleEn = clean(val(a[index + Number(!helper) + 1], true) || key);
        if (f.title !== titleEn) f.titleEn = titleEn;
        const hintNode = a[index + Number(!helper) + 2];
        const hint = clean(val(hintNode));
        if (hint && !hint.includes('%') && hint !== 'null') f.hint = hint;
        if (f.hint && clean(val(hintNode, true)) !== hint) f.hintEn = clean(val(hintNode, true));
        if (helper) f.datatype = method.includes('MAC') ? 'macaddr' : 'ipaddr';
        const prior = fields.find((field) => field.key === key);
        if (!prior) fields.push(f);
        if (variable) current[variable] = prior || f;
      } else {
        const field = current[receiver];
        if (!field) continue;
        if (method === 'value') {
          const value = val(a[0]),
            label = val(a[1]);
          if (value != null && ['number', 'string'].includes(typeof value)) {
            const choices = (field.choices ||= []);
            if (!choices.some((c) => c[0] === String(value))) {
              const text = clean(label ?? value),
                english = clean(val(a[1], true) ?? value);
              choices.push(text === english ? [String(value), text] : [String(value), text, english]);
            }
          }
        } else if (method === 'depends') {
          const k = val(a[0]),
            v = val(a[1]);
          if (k && typeof k === 'object' && !Array.isArray(k)) (field.depends ||= []).push(k);
          if (typeof k === 'string' && v != null) (field.depends ||= []).push({ [k]: v });
        }
      }
    }
  }
  return { extract, schemas, trans };
}
