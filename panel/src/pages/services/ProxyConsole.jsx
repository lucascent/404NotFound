import { useState } from 'react';
import { getLanguage, tr, MessageError } from '../../i18n/language.js';
import { currentSession } from '../../lib/ubus.js';
import { Button, FormRow, Select, Toolbar } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { useAction } from '../PageTools.jsx';
import { useConsoleReturn } from './WebConsole.jsx';

const modules = {
  mosdns: [
    ['basic', '基本设置与自定义配置'],
    ['rules', '分流规则'],
    ['update', '规则与数据库更新'],
    ['statistics', '查询统计'],
    ['logs', '运行日志'],
  ],
  turboacc: [['', '加速引擎与平台选项']],
  openclash: [
    ['client', '运行概览与代理控制台'],
    ['settings', '插件设置'],
    ['config-overwrite', '覆写设置'],
    ['config-subscribe', '订阅管理'],
    ['config', '配置文件管理'],
    ['log', '运行日志'],
  ],
  homeproxy: [
    ['client', '客户端与分流'],
    ['node', '节点与订阅'],
    ['server', '服务端设置'],
    ['status', '服务状态与日志'],
  ],
};

export default function ProxyConsole({ page, available, onReturn }) {
  const sections = modules[page.id];
  const [section, choose] = useState(sections[0][0]);
  const [frame, show] = useState('');
  useConsoleReturn(frame,onReturn);
  const action = useAction();
  async function open() {
    const response = await fetch('/cgi-bin/plugin-session?lang=' + encodeURIComponent(getLanguage()), {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'Content-Type': 'application/vnd.openwrt-panel.session' },
      body: currentSession()?.sid,
    });
    if (!response.ok || (await response.text()).trim() !== 'OK')
      throw new MessageError('无法打开插件控制台，请检查会话与插件管理权限。');
    show('/cgi-bin/luci/admin/services/' + page.id + (section ? '/' + section : ''));
  }
  return (
    <Tile icon={page.icon} title={tr('完整管理界面')}>
      <FormRow label={tr('进入页面')}>
        <Select
          value={section}
          onChange={choose}
          options={sections.map(([key, label]) => [key, tr(label)])}
        />
      </FormRow>
      <Toolbar>
        <Button
          variant="primary"
          busy={action.busy}
          disabled={!available || __PANEL_SIMULATOR__}
          onClick={() => action.run(open)}
        >
          {tr('打开管理界面')}
        </Button>
        {frame && (
          <>
            <a href={frame} className="sbtn" target="_blank" rel="noreferrer">
              {tr('在新标签页打开')}
            </a>
            <Button onClick={() => { show(''); onReturn?.(); }}>{tr('关闭')}</Button>
          </>
        )}
      </Toolbar>
      {__PANEL_SIMULATOR__ && (
        <p className="tile__note">{tr('完整管理界面由设备上的插件提供。开发模拟器可操作本页的配置表单。')}</p>
      )}
      {frame && (
        <p className="tile__note">{tr('原版插件页通过插件自己的接口保存。关闭后会重新读取设备状态。')}</p>
      )}
      {frame && (
        <iframe className="proxy-console" title={page.title} src={frame} referrerPolicy="same-origin" />
      )}
    </Tile>
  );
}
