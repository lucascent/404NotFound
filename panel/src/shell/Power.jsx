import { useEffect, useRef, useState } from 'react';
import { tr, msg } from '../i18n/language.js';
import { call } from '../lib/ubus.js';
import { execOk } from '../lib/fs.js';
import { Dialog, useFeedback } from '../ui/Feedback.jsx';
import { useDeviceTask, WaitForDevice } from '../ui/deviceTask.jsx';
import { useAction } from '../pages/PageTools.jsx';

// Asks the shell for 重启 or 关机 from anywhere else (the overview's 快捷操作): the same
// confirmation and the same wait for the router to come back.
export const requestPower = (kind) => dispatchEvent(new CustomEvent('panel-power', { detail: kind }));

// 重启 and 关机, asked for from the power button by the user row (AccountControls). The shell
// keeps this rather than the sidebar, so the wait outlives the sidebar: a narrower window swaps it
// for the dock, and on a phone the account sheet closes.
export function usePower() {
  const { confirm } = useFeedback();
  const action = useAction();
  const [task, begin] = useDeviceTask();
  const [off, setOff] = useState(false);
  const restart = async () => {
    if (await confirm({
      title: msg('重启路由器？'),
      body: msg('网络连接会中断约 1 分钟。'),
      action: msg('重启'),
      danger: true,
    }))
      await begin('reboot', () => call('system', 'reboot', {}, { checkSession: false }));
  };
  const shutdown = async () => {
    if (!await confirm({
      title: msg('关闭路由器电源？'),
      body: msg('所有网络连接将中断，需要重新接通电源才能恢复。'),
      action: msg('确认关机'),
      danger: true,
    }))
      return;
    try {
      await execOk('/sbin/poweroff', []);
    } catch (e) {
      // The router dropping the connection mid-request is the shutdown beginning.
      if (![7, 10].includes(e.code)) throw e;
    }
    setOff(true);
  };
  const ask = kind => action.run(kind === 'reboot' ? restart : shutdown);
  const asked = useRef(ask);
  asked.current = ask;
  useEffect(() => {
    const on = (e) => ['reboot', 'poweroff'].includes(e.detail) && asked.current(e.detail);
    addEventListener('panel-power', on);
    return () => removeEventListener('panel-power', on);
  }, []);
  // Switched off, the router answers nothing more: the dialog has no way out but a reload.
  const layer = task ? <WaitForDevice task={task} /> : off ? (
    <Dialog title={tr('正在关机…')} compact>
      <p>{tr('关机指令已发送。')}{tr('重新接通电源后，刷新本页即可登录。')}</p>
    </Dialog>
  ) : null;
  return { ask, busy: action.busy, layer };
}
