import { formatMessage, getLanguage, tr } from '../i18n/language.js';
import { available, pageById, pageGroups } from '../pages/pages.js';
import { displayField, fields } from '../lib/formSchema.js';
import { navigate } from '../lib/route.js';

// The settings search (SettingsSearch.jsx): every page, every tab, and the settings that sit
// straight on a page, so a hit can open that page and point at its row. Settings inside a
// table's editor (one interface, one rule) are left out: there is no single row to land on.
// Loaded on first use, since the field schema is large and only the page chunks need it otherwise.

// Single-section forms drawn on a page tab from the field schema. `tabs` maps a schema tab to the
// page tab that shows it, where the two names differ (pages/network/Settings.jsx `dhcpTabs`).
const schemaForms = [
  { page: 'dhcp', group: 'dhcp.dnsmasq', tabs: { pxe_tftp: 'pxe' } },
  { page: 'dhcp', group: 'dhcp.odhcpd', tab: 'general', requires: 'odhcpd' },
  { page: 'dns', group: 'dns.dnsmasq', tabs: { dnssecopt: 'dnssec', filteropts: 'filter' } },
  { page: 'interfaces', group: 'interface.globals', tab: 'globals' },
  { page: 'firewall', group: 'firewall.defaults', tab: 'zones' },
  { page: 'mounts', group: 'mounts.global' },
  { page: 'admin', group: 'uhttpd.uhttpd', tab: 'http' },
];
// The 系统 page writes its rows by hand (pages/system/System.jsx); same keys as its `field()` calls.
const systemRows = {
  general: [
    ['hostname', '主机名'],
    ['description', '描述'],
    ['notes', '备注'],
    ['zonename', '时区'],
    ['clock_timestyle', '完整时区名称'],
    ['clock_hourcycle', '时间格式'],
  ],
  logging: [
    ['log_size', '系统日志缓冲区（KiB）'],
    ['log_ip', '远程日志服务器'],
    ['log_port', '远程日志端口'],
    ['log_proto', '远程日志协议'],
    ['log_file', '系统日志文件'],
    ['conloglevel', '内核日志输出级别'],
    ['cronloglevel', '计划任务日志级别'],
  ],
  timesync: [
    ['enabled', 'NTP 客户端'],
    ['enable_server', '提供 NTP 服务'],
    ['use_dhcp', '使用 DHCP 提供的时间服务器'],
    ['server', '上游 NTP 服务器'],
  ],
  zram: [
    ['zram_size_mb', '压缩内存大小（MB）'],
    ['zram_comp_algo', '压缩算法'],
  ],
};
// Other words people reach a page by. Matched only, never shown.
const pageWords = {
  overview: 'dashboard home 首页 仪表盘',
  wireless: 'wifi wlan ssid 热点 无线网络',
  interfaces: 'wan lan pppoe 拨号 网口 上网',
  firewall: 'nat 端口映射',
  dhcp: 'lease 租约 分配',
  dns: 'dnsmasq resolver 解析',
  diagnostics: 'ping traceroute nslookup',
  logs: 'syslog dmesg',
  processes: 'top ps',
  software: 'apk opkg package 插件 安装',
  admin: 'password ssh https 密码',
  flash: 'sysupgrade firmware 固件 恢复出厂 reset',
  changes: 'history rollback 回滚 历史',
  startup: 'init rc.local 开机',
  crontab: 'cron 定时',
  reboot: 'restart reboot',
  poweroff: 'shutdown',
  system: 'hostname ntp',
};
const hidden = new Set(['confirm-address']);

// Lower case, full-width folded, no spaces or joiners: "IPv6 路由" and "ipv6路由" are one string.
const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·・_\-–—/()（）]+/g, '');
const other = (zh) => (getLanguage() === 'en' ? zh : formatMessage('en', zh));

function entry({ kind, page, tab = null, field = null, title, alt, path: trail, words = [], hint }) {
  // 系统 › 系统 › 常规设置 reads as 系统 › 常规设置.
  const path = trail.filter((p, i) => p !== trail[i - 1]);
  return {
    id: [kind, page.id, tab || '', field || ''].join(':'),
    kind,
    page: page.id,
    tab,
    field,
    title,
    path,
    icon: page.icon,
    match: {
      title: norm(title),
      alt: norm(alt),
      key: norm(field),
      path: path.map(norm),
      words: words.filter(Boolean).flatMap((w) => String(w).split(/\s+/)).map(norm).filter(Boolean),
      hint: norm(hint),
    },
  };
}

export function buildIndex(features) {
  const out = [];
  const pages = [];
  for (const group of pageGroups())
    for (const page of group.pages)
      if (!hidden.has(page.id) && available(page, features)) pages.push({ ...page, group });
  for (const id of ['reboot', 'poweroff']) if (pageById(id)) pages.push(pageById(id));

  for (const page of pages) {
    const groupTitle = page.group.title;
    const words = [pageWords[page.id], page.plugin?.purpose && tr(page.plugin.purpose), page.plugin?.purpose && other(page.plugin.purpose)];
    out.push(entry({ kind: 'page', page, title: page.title, alt: other(page.zh ?? page.title), path: [groupTitle], words }));
    for (const t of page.tabs) {
      if (!available(t, features) || t.title === page.title) continue;
      out.push(entry({ kind: 'tab', page, tab: t.id, title: t.title, alt: other(t.zh ?? t.title), path: [groupTitle, page.title] }));
    }
  }

  const tabOf = (page, id) => page.tabs.find((t) => t.id === id);
  const addField = (page, tabId, key, title, alt, hint) => {
    const t = tabId ? tabOf(page, tabId) : null;
    if (tabId && (!t || !available(t, features))) return;
    out.push(entry({
      kind: 'field', page, tab: tabId, field: key, title, alt, hint,
      path: [page.group.title, page.title, ...(t && t.title !== page.title ? [t.title] : [])],
    }));
  };

  for (const form of schemaForms) {
    const page = pageById(form.page);
    if (!page || !available(page, features) || (form.requires && !features[form.requires])) continue;
    for (const def of fields(form.group)) {
      if (def.key.startsWith('$')) continue;
      const shown = displayField(def);
      const tabId = page.tabs.length ? form.tab || form.tabs?.[def.tab] || def.tab : null;
      const alt = getLanguage() === 'en' ? def.title : def.titleEn ?? formatMessage('en', def.title);
      addField(page, tabId, def.key, shown.title, alt, shown.hint);
    }
  }
  const system = pageById('system');
  for (const [tabId, rows] of Object.entries(systemRows))
    for (const [key, zh] of rows) addField(system, tabId, key, tr(zh), other(zh));

  // One row per name and place: a key the schema lists twice (a family extra) stays once.
  const seen = new Set();
  return out.filter((e) => !seen.has(e.id) && seen.add(e.id));
}

// How well one word of the query fits one string: whole, at the start, inside, or (for titles
// only) its letters in order.
function fit(hay, term, loose) {
  if (!hay) return 0;
  if (hay === term) return 100;
  if (hay.startsWith(term)) return 82;
  const at = hay.indexOf(term);
  if (at > 0) return 66 - Math.min(10, at);
  if (!loose || term.length < 2) return 0;
  let i = 0;
  for (const ch of hay) if (ch === term[i]) i++;
  return i === term.length ? 28 : 0;
}
const kindBonus = { page: 8, tab: 5, field: 0 };

export function search(index, query, limit = 60) {
  const terms = String(query).trim().split(/\s+/).map(norm).filter(Boolean);
  if (!terms.length) return [];
  const scored = [];
  for (const [order, e] of index.entries()) {
    const m = e.match;
    let total = 0;
    for (const term of terms) {
      const best = Math.max(
        fit(m.title, term, true),
        fit(m.alt, term, true) * 0.92,
        fit(m.key, term, false) * 0.8,
        ...m.words.map((w) => fit(w, term, false) * 0.62),
        ...m.path.map((p) => fit(p, term, false) * 0.5),
        term.length >= 2 && m.hint.includes(term) ? 18 : 0,
      );
      if (!best) {
        total = 0;
        break;
      }
      total += best;
    }
    if (total) scored.push({ e, score: total + kindBonus[e.kind], order });
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((s) => s.e);
}

// The last few places opened from the search, shown before anything is typed.
const RECENT = 'openwrt-panel.search-recent';
export function recent(index) {
  let ids = [];
  try {
    ids = JSON.parse(localStorage.getItem(RECENT) || '[]');
  } catch {
    /* none kept */
  }
  const byId = new Map(index.map((e) => [e.id, e]));
  return ids.map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
}
function remember(e) {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT) || '[]').filter((id) => id !== e.id);
    localStorage.setItem(RECENT, JSON.stringify([e.id, ...ids].slice(0, 12)));
  } catch {
    /* not kept */
  }
}

// Open what was chosen. A setting is then looked for on its page once that page has drawn it
// (its data may still be loading); found, it is unfolded, brought to the middle, lit for a moment
// and focused. A row that its other settings keep hidden is simply not found: the tab is still
// the right place.
let stopReveal = null;
export function open(e) {
  remember(e);
  stopReveal?.();
  stopReveal = null;
  navigate(e.page, e.tab);
  if (e.field) stopReveal = reveal(e);
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function reveal(e) {
  const shell = document.querySelector('.shell');
  if (!shell) return null;
  const selector =
    `.shell__stage[data-page="${CSS.escape(e.page)}"]` +
    (e.tab ? `[data-tab="${CSS.escape(e.tab)}"]` : '') +
    ` .frow[data-field="${CSS.escape(e.field)}"]`;
  const find = () => {
    const rows = [...shell.querySelectorAll(selector)].filter((r) => !r.closest('[inert], [aria-hidden="true"]'));
    return rows.find((r) => r.querySelector('.frow__label')?.textContent.trim() === e.title) || rows[0];
  };
  let done = false,
    timer = 0,
    frame = 0;
  const stop = () => {
    done = true;
    watcher.disconnect();
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
  const check = () => {
    if (done || !find()) return;
    stop();
    // Let the page settle first: a new page scrolls itself to the top after it draws.
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => {
      const row = find();
      if (row) light(row);
    })));
  };
  const watcher = new MutationObserver(check);
  watcher.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-page', 'data-tab'] });
  timer = setTimeout(stop, 10000);
  check();
  return () => {
    stop();
  };
}

function light(row) {
  for (let d = row.parentElement?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
  // Moved only when it is not already in plain view (clear of the header, and of a save bar).
  const main = row.closest('.shell__main'),
    box = row.getBoundingClientRect(),
    view = main?.getBoundingClientRect();
  if (!view || box.top < view.top + 90 || box.bottom > view.bottom - 110)
    row.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });
  row.removeAttribute('data-found');
  void row.offsetWidth;
  row.setAttribute('data-found', '');
  setTimeout(() => row.removeAttribute('data-found'), 2600);
  if (matchMedia('(pointer: coarse)').matches) return;
  const label = row.querySelector('.frow__label');
  const control =
    (label?.htmlFor && document.getElementById(label.htmlFor)) ||
    row.querySelector('.frow__control :is(input, select, textarea, button):enabled');
  control?.focus({ preventScroll: true });
}
