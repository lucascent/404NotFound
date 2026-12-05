import { tr } from '../i18n/language.js';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Glass } from '../components/Glass.jsx';
import { Button, FormRow, Input } from './Fields.jsx';
import { applyAddress } from '../lib/uci.js';
import { transactionAddress } from '../lib/historyTransactions.js';
import { Dialog } from './Feedback.jsx';

function Countdown({ txn }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil((txn.deadline - now) / 1000));
  return (
    <Dialog title={tr('正在应用配置')} compact>
      <div className="apply-progress">
        <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="28" />
          <circle cx="32" cy="32" r="28" pathLength="90" strokeDasharray={seconds + ' 90'} />
        </svg>
        <b>{seconds}</b>
      </div>
      <p>{tr('正在等待路由器确认，剩余 {0} 秒。', seconds)}</p>
      {txn.newOrigin && __PANEL_SIMULATOR__ && (
        <p>{tr('模拟管理地址为 {0}，本页会在本地完成确认。', txn.newOrigin)}</p>
      )}
      {txn.newOrigin && !__PANEL_SIMULATOR__ && (
        <p>
          {tr('新地址为 {0}。如果页面没有自动跳转，在 90 秒内', txn.newOrigin)}
          <a href={transactionAddress(txn)} target="_blank" rel="noreferrer">
            {tr('打开新地址')}
          </a>
          {tr('，用同一账户登录并确认。')}
        </p>
      )}
    </Dialog>
  );
}
function AddressPrompt({ request }) {
  const [value, setValue] = useState('');
  let origin;
  try { origin = applyAddress(value); } catch { /* keep editing */ }
  return (
    <Dialog title={tr('确认管理地址')} compact onClose={() => request.finish(null)} footer={<>
      <Button onClick={() => request.finish(null)}>{tr('取消')}</Button>
      <Button variant="primary" disabled={!origin} onClick={() => request.finish(origin)}>{tr('更改地址')}</Button>
    </>}>
      <FormRow label={tr('应用后的访问地址')} hint={tr('请确认新地址。90 秒内未能确认时，路由器会恢复旧配置。')}>
        <Input value={value} onChange={setValue} inputMode="url" placeholder="http://192.168.1.1/" />
      </FormRow>
    </Dialog>
  );
}
export function SaveBar({ form, newAddress }) {
  const invalid = Object.keys(form.errors).length;
  const scrollToError = () =>
    document.querySelector('.frow[data-invalid], .vlan-id [aria-invalid="true"]')?.scrollIntoView({ block: 'center' });
  if (form.addressRequest) return <AddressPrompt request={form.addressRequest} />;
  if (form.txn) return <Countdown txn={form.txn} />;
  if (form.outcome) {
    const rolled = form.outcome.status === 'rolledBack', finishing = form.outcome.status === 'finishing';
    return (
      <Dialog
        title={rolled ? tr('配置已回滚') : finishing ? tr('配置恢复尚未完成') : tr('尚未核实配置')}
        compact
        footer={
          rolled ? (
            <Button variant="primary" onClick={form.acknowledge}>
              {tr('我知道了')}
            </Button>
          ) : (
            <Button variant="primary" onClick={form.checkOutcome}>
              {tr('重试')}
            </Button>
          )
        }
      >
        {rolled
          ? tr('无法确认新配置，已重新读取并核实路由器恢复了原来的设置。')
          : finishing ? tr('配置已确认，部分文件仍待写回。检查设备上的文件后点重试。')
            : tr('无法核实路由器当前的设置。恢复连接后点重试。')}
      </Dialog>
    );
  }
  if (!form.dirty) return null;
  return createPortal(
    <Glass tier="float" set="pane" className="savebar" aria-label={tr('未保存的更改')}>
      <div className="savebar__row">
        <span className="savebar__text">
          {tr('{0} 项更改未保存', form.dirty)}
          {invalid > 0 && <small className="dtable__note">{tr('有 {0} 处填写不正确', invalid)}</small>}
        </span>
        <Button disabled={form.busy} onClick={form.revert}>
          {tr('撤销更改')}
        </Button>
        <span
          aria-label={invalid ? tr('有 {0} 处填写不正确', invalid) : undefined}
          tabIndex={invalid ? 0 : undefined}
          onFocus={invalid ? scrollToError : undefined}
          onPointerDown={invalid ? scrollToError : undefined}
        >
          <Button
            variant="primary"
            busy={form.busy}
            disabled={Boolean(invalid)}
            onClick={() => form.save({ newAddress })}
          >
            {tr('保存并应用')}
          </Button>
        </span>
      </div>
    </Glass>,
    document.body,
  );
}
