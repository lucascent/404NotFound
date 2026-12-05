// How a 配置记录 entry is named, wherever one is shown: the page itself (pages/system/Changes.jsx)
// and the overview's 最近更改 tile.
import { getLanguage, tr } from '../i18n/language.js';
import { pageById } from '../pages/pages.js';

const format = (date, options) => new Intl.DateTimeFormat(getLanguage(), { hourCycle: 'h23', ...options }).format(date);
const stamp = (date) => format(date, { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const shortPath = (path) => path.replace(/^\/etc\/config\//, '');
const serviceActions = {
  start: '启动服务', stop: '停止服务', restart: '重启服务', enable: '启用开机启动', disable: '关闭开机启动',
};
export const serviceOutcome = outcome =>
  tr(({ applied: '已生效', rolledBack: '已恢复原状态', partial: '部分状态尚未恢复', failed: '操作失败' })[outcome] || '未报告');
export function titleOf(entry) {
  if (entry.kind === 'service') return [tr(serviceActions[entry.action] || '服务操作'), entry.object].filter(Boolean).join(' · ');
  if (entry.kind === 'baseline') return tr('出厂基准');
  if (entry.kind === 'external') return tr('面板外修改');
  if (entry.target) {
    const title = entry.target === 'baseline' ? tr('恢复到基准') : entry.targetTime
      ? tr('恢复到 {0} 的版本', stamp(new Date(entry.targetTime))) : tr('恢复到此版本');
    return [title, entry.object && shortPath(entry.object)].filter(Boolean).join(' · ');
  }
  const page = pageById(entry.page);
  return [page?.title || entry.page || tr('面板'), page?.tabs.find((t) => t.id === entry.tab)?.title || entry.tab, entry.object]
    .filter(Boolean).join(' · ');
}
export function summary(entry) {
  if (entry.kind === 'service') return [serviceOutcome(entry.outcome), ...(entry.peers || [])].join(' · ');
  if (entry.kind === 'password') return tr('内容不记录');
  if (entry.kind === 'baseline') return tr('首次启动时生成');
  return [tr('{0} 项', entry.summary.count), entry.summary.paths.map(shortPath).join(tr('、'))].filter(Boolean).join(' · ');
}
