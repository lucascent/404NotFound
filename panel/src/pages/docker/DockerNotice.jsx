import { tr } from '../../i18n/language.js';
import { useEffect, useRef, useState } from 'react';
import { readPref, writePref } from '../../lib/prefs.js';
import { navigate } from '../../lib/route.js';
import { currentSession } from '../../lib/ubus.js';
import { read, write } from '../../lib/storage.js';
import { Dialog } from '../../ui/Feedback.jsx';

// Shown the first time someone opens any Docker page: most routers don't need Docker, and it
// can clash with the rest of the router. "Don't show again" is kept on the router
// (lib/prefs.js); continuing without it only quiets the notice for this sign-in.
const PREF = 'docker_notice_ack';
const SESSION_KEY = 'openwrt-panel.docker-notice.sid';
const WAIT = 3;
let known = null; // The router's answer, read once per page load.

const risks = [
  ['端口冲突', '容器占用 53、80、443 等端口后，DNS、管理面板或代理插件可能无法工作'],
  ['网络规则冲突', 'Docker 会自动修改防火墙和转发规则，可能导致局域网设备断网，或代理、端口转发失效'],
  ['占满存储', '镜像和容器数据增长很快，系统分区写满后，路由器可能无法保存设置，甚至无法正常启动'],
  ['占用资源', '容器会占用内存和 CPU，可能导致路由器卡顿或断流'],
];

function NoticeText() {
  return <div className="docker-notice">
    <p>{tr('Docker 适合有一定 Linux 和网络基础的用户。路由器上的大多数需求，用现成的插件就能实现，不需要 Docker。')}</p>
    <p>{tr('在路由器上运行 Docker 可能带来这些问题：')}</p>
    <ul>
      {risks.map(([head, text]) => <li key={head}><b>{tr(head)}</b>{tr('：')}{tr(text)}</li>)}
    </ul>
    <p>{tr('如果你不确定自己是否需要 Docker，建议先不要启用。确实需要的话，建议把 Docker 数据目录放在外接硬盘或独立分区上。')}</p>
  </div>;
}

function leave() {
  // Back to where they came from; opened straight from an address, to the overview instead.
  if ((history.state?.panelPos ?? 0) > 0) history.back();
  else navigate('overview', null, true);
}

// First visit: asks before going on. `review` re-opens the same text from the engine page.
export function DockerNoticeDialog({ review, onClose }) {
  const [left, setLeft] = useState(review ? 0 : WAIT), [never, setNever] = useState(false);
  const back = useRef(null);
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  // The dialog focuses its first field; going back is the safer default.
  useEffect(() => { if (!review) back.current?.focus({ preventScroll: true }); }, [review]);
  const proceed = () => {
    write(SESSION_KEY, currentSession()?.sid ?? true);
    if (never) {
      known = true;
      writePref(PREF, true);
    }
    onClose();
  };
  if (review) return <Dialog title={tr('使用 Docker 前请先了解')} onClose={onClose}
    footer={<button type="button" className="sbtn docker-notice__ok" onClick={onClose}>{tr('知道了')}</button>}>
    <NoticeText />
  </Dialog>;
  return <Dialog title={tr('使用 Docker 前请先了解')} onClose={leave}
    footer={<>
      <button type="button" className="sbtn" disabled={left > 0} onClick={proceed}>
        {tr('我了解风险，继续使用')}{left > 0 && <span className="docker-notice__wait">{tr('（{0}）', left)}</span>}
      </button>
      <button type="button" className="sbtn sbtn--primary" ref={back} onClick={leave}>{tr('返回')}</button>
    </>}>
    <NoticeText />
    <label className="docker-notice__never">
      <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
      <span>{tr('不再提示')}</span>
    </label>
  </Dialog>;
}

// Whether the first-visit notice should show: null while the router is asked.
export function useDockerNotice() {
  const sid = currentSession()?.sid ?? true;
  const quiet = read(SESSION_KEY) === sid;
  const [show, setShow] = useState(quiet || known ? false : null);
  useEffect(() => {
    if (show !== null) return;
    let live = true;
    readPref(PREF).then((value) => {
      if (value === true) known = true;
      if (live) setShow(value !== true);
    });
    return () => { live = false; };
  }, [show]);
  return [show === true, () => setShow(false)];
}
