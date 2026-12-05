import { tr, msg } from '../../i18n/language.js';
import { useState } from 'react';
import { mayLeave } from '../../lib/route.js';
import { trackedWrite } from '../../lib/historyActivity.js';
import { previewGuard, applyGuard } from '../../lib/serviceGuard.js';
import { Button, FormRow, Toolbar } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { useAction } from '../PageTools.jsx';
import { encodeValues, invoke, opsPath } from './OperationForm.jsx';
export default function FrpSource({ name, page, mode, refresh, available }) {
  const action = useAction(),
    { confirm } = useFeedback(),
    [message, setMessage] = useState('');
  const native = mode === 'native',
    next = native ? 'uci' : 'native',
    label = native ? '恢复 UCI 配置' : '启用原生配置';
  async function apply() {
    if (
      !(await mayLeave()) ||
      !(await confirm({
        title: msg('{0}？', msg(label)),
        body: native
          ? msg('恢复启用原生模式前保留的 UCI 设置，正在运行的实例会重启。')
          : msg('使用下方已保存的 JSON 文件，并保留现有 UCI 设置。正在运行的实例会重启。'),
        action: msg(label),
      }))
    )
      return;
    await trackedWrite(['/etc/config/' + name, '/etc/openwrt-panel/' + name + '.previous'], switchSource);
  }
  async function switchSource() {
    const id = name + '-' + next;
    setMessage('');
    const request = {service: 'frp', action: next, id: name};
    const proof = await previewGuard(request, confirm);
    if (proof) {
      await applyGuard(request, proof, confirm);
      refresh();
      setMessage('配置来源已切换。');
      return;
    }
    await invoke(opsPath, ['run', id, encodeValues({})]);
    for (let n = 0; n < 60; n++) {
      const state = await invoke(opsPath, ['result', id]);
      if (state.startsWith('done ')) {
        if (!state.startsWith('done 0\n'))
          throw Error(state.slice(state.indexOf('\n') + 1).trim() || '切换配置失败。');
        refresh();
        setMessage('配置来源已切换。');
        return;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    refresh();
    setMessage('服务仍在切换，可刷新查看设备报告的状态。');
  }
  return (
    <Tile icon={page.icon} title={tr('配置来源')}>
      <FormRow label={tr('当前使用')}>{native ? tr('原生 JSON 文件') : tr('OpenWrt UCI 配置')}</FormRow>
      <Toolbar>
        <Button disabled={!available} busy={action.busy} onClick={() => action.run(apply)}>
          {tr(label)}
        </Button>
        {message && <span role="status">{tr(message)}</span>}
      </Toolbar>
    </Tile>
  );
}
