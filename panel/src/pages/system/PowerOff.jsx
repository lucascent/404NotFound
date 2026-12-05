import { useState } from 'react';
import { tr, msg } from '../../i18n/language.js';
import { execOk } from '../../lib/fs.js';
import { Button } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { useAction } from '../PageTools.jsx';

export default function PowerOff({ page }) {
  const [sent, setSent] = useState(false);
  const { confirm } = useFeedback(),
    action = useAction();
  async function shutdown() {
    if (
      !(await confirm({
        title: msg('关闭路由器电源？'),
        body: msg('所有网络连接将中断，需要重新接通电源才能恢复。'),
        action: msg('确认关机'),
        danger: true,
      }))
    )
      return;
    await execOk('/sbin/poweroff', []);
    setSent(true);
  }
  return (
    <div className="bento">
      <Tile icon={page.icon} title={tr('关闭路由器电源')}>
        <p role="status">
          {sent ? tr('关机指令已发送。') : tr('所有网络连接将中断，需要重新接通电源才能恢复。')}
        </p>
        <Button
          variant="solid-danger"
          busy={action.busy}
          disabled={sent || action.busy}
          onClick={() => action.run(shutdown)}
        >
          {tr('关机')}
        </Button>
      </Tile>
    </div>
  );
}
