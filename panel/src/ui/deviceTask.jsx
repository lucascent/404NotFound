import { useEffect, useState } from 'react';
import { tr, msg } from '../i18n/language.js';
import { call, currentSession, forgetSession } from '../lib/ubus.js';
import { blockNavigation } from '../lib/route.js';
import { Dialog, useFeedback } from './Feedback.jsx';

// Restarting the router, flashing firmware or resetting it: the panel holds the page under a
// dialog until the new boot answers, then returns to sign-in. Used by 备份与升级 and by the power
// button by the user row (shell/Power.jsx).
export function useDeviceTask() {
  const [task, setTask] = useState(null);
  const begin = async (kind, run, resetAddress = false) => {
    const { uptime } = await call('system', 'info'),
      sid = currentSession()?.sid;
    const pending = { kind, uptime, sid, start: Date.now(), resetAddress };
    setTask(pending);
    try {
      await run();
    } catch (e) {
      // The router dropping the connection mid-request is the restart beginning.
      if (![7, 10].includes(e.code)) {
        setTask(null);
        throw e;
      }
    }
  };
  return [task, begin];
}

export function WaitForDevice({ task }) {
  const [elapsed, setElapsed] = useState(0),
    { toast } = useFeedback();
  useEffect(() => {
    let live = true,
      timer;
    const interval = setInterval(() => setElapsed(Math.floor((Date.now() - task.start) / 1000)), 1000);
    const unblock = blockNavigation(() => false);
    const check = async () => {
      try {
        await call(
          'session',
          'access',
          { scope: 'ubus', object: 'session', function: 'login' },
          { sid: '0'.repeat(32), checkSession: false, timeout: 1800 },
        );
        let restarted = false;
        try {
          const board = await call(
            'system',
            'info',
            {},
            { sid: task.sid, checkSession: false, timeout: 1800 },
          );
          restarted = task.uptime != null && Number(board.uptime) < task.uptime;
        } catch (e) {
          if ([4, 6, -32002].includes(e.code)) restarted = true;
          else throw e;
        }
        if (live && restarted) {
          forgetSession();
          location.hash = '#/overview';
          window.dispatchEvent(new Event('panel-device-restarted'));
          toast(
            task.kind === 'firmware'
              ? msg('固件已更新')
              : task.kind === 'reset'
                ? msg('出厂设置已恢复')
                : msg('路由器已重启'),
            'success',
          );
          return;
        }
      } catch {
        /* Wait for the new boot to answer. */
      }
      if (live) timer = setTimeout(check, 2000);
    };
    timer = setTimeout(check, 2000);
    return () => {
      live = false;
      clearInterval(interval);
      clearTimeout(timer);
      unblock();
    };
  }, [task, toast]);
  return (
    <Dialog
      title={
        task.kind === 'firmware'
          ? tr('正在刷写固件…')
          : task.kind === 'reset'
            ? tr('正在恢复出厂设置…')
            : tr('正在重启路由器…')
      }
    >
      <p>{tr('已等待 {0} 秒，设备恢复后会返回登录页。', elapsed)}</p>
      {task.kind === 'firmware' && <p>{tr('请保持供电。')}</p>}
      {task.resetAddress && <p>{tr('恢复后的管理地址可能是 192.168.1.1。')}</p>}
    </Dialog>
  );
}
