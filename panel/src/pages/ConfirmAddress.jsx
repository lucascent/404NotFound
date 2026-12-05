import { tr, msg } from '../i18n/language.js';
import { useEffect, useState } from 'react';
import { IconGlobe } from '../components/icons.jsx';
import { describeError } from '../lib/ubus.js';
import { confirmApply } from '../lib/uci.js';
import { addressTransaction, historyOperation, historyWarning } from '../lib/historyTransactions.js';
import { navigate } from '../lib/route.js';
import { Button } from '../ui/Fields.jsx';
import { Alert } from '../components/controls.jsx';
import { Tile } from '../ui/Tile.jsx';
import { useFeedback } from '../ui/Feedback.jsx';

// New origins have separate session storage. rpcd can reclaim an active apply session when
// its owner signs in again. This fallback works even when cross-origin requests are disabled.
export function ConfirmAddress({ deadline }) {
  const [now, setNow] = useState(Date.now),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(null),
    [error, setError] = useState('');
  const { toast } = useFeedback();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const txn = addressTransaction(deadline);
  const remaining = Math.ceil(((txn?.deadline || 0) - now) / 1000);
  const valid = Number.isFinite(remaining) && remaining > 0 && remaining <= 90;
  const token = txn?.historyRestore ? txn.historyToken : null;
  useEffect(() => {
    if (valid || !token) return;
    let active = true;
    historyOperation('restore', { phase: 'status', token }).then((reply) => {
      if (active) setStatus(reply.status);
    }).catch(() => {});
    return () => { active = false; };
  }, [valid, token]);
  const keep = async () => {
    if ((!valid && status !== 'finishing') || busy) return;
    setBusy(true);
    try {
      const result = await confirmApply(txn, { timeout: 10000 });
      toast(result?.warning ? msg(historyWarning(result.warning)) : msg('已保存并生效'), result?.warning ? 'error' : 'success');
      navigate(txn.historyRestore ? 'changes' : 'overview', null, true);
    } catch (e) {
      if (e.reason === 'partial') { setStatus('finishing'); setError(''); }
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="bento">
      <Tile icon={IconGlobe} title={tr('确认管理地址')}>
        <p className="hero-num hero-num--sm">{location.origin}</p>
        <p>
          {status === 'finishing' ? tr('配置已确认，部分文件仍待写回。检查设备上的文件后点重试。')
            : status === 'confirmed' ? tr('已保存并生效')
            : status === 'rolledBack' ? tr('配置已回滚')
            : valid
            ? tr('已通过这个地址连接到路由器。保留设置还剩 {0} 秒。', remaining)
            : tr('确认时限已结束。重新打开原管理地址，检查路由器的设置。')}
        </p>
        {error && <Alert>{error.code === 5 ? tr('路由器没有等待确认的配置。') : describeError(error)}</Alert>}
        <div className="toolbar kit-actions">
          {(valid || status === 'finishing') && (
            <Button variant="primary" busy={busy} onClick={keep}>
              {status === 'finishing' ? tr('重试') : tr('保留此地址')}
            </Button>
          )}
          {txn?.historyRestore && !valid && <Button onClick={() => navigate('changes', null, true)}>{tr('配置记录')}</Button>}
          <Button onClick={() => navigate('overview', null, true)}>{tr('返回概览')}</Button>
        </div>
      </Tile>
    </div>
  );
}
