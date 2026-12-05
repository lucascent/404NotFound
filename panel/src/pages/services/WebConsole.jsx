import { tr } from '../../i18n/language.js';
import { useEffect, useState } from 'react';
import { IconGlobe } from '../../components/icons.jsx';
import { consoleAddress } from '../../lib/serviceCatalog.js';
import { Button, FormRow, Input, Loading, Select, Toolbar } from '../../ui/Fields.jsx';
import { execOk } from '../../lib/fs.js';
import { useResource } from '../PageTools.jsx';
import { Tile } from '../../ui/Tile.jsx';

const features = {
  lucky: '端口转发、Web 服务、动态 DNS、证书、网络唤醒和存储均由当前 Lucky 核心提供。',
  adguardhome: '在此完成初始设置，管理 DNS、客户端、过滤器、重写、DHCP、查询日志和统计。',
  ttyd: '连接所选终端实例，使用该实例配置的身份验证和输入权限。',
  frp: '查看当前转发连接、代理流量及服务端统计。',
};
export function WebConsole(props) {
  const { name, available = true, port, basePath = '/' } = props;
  const endpoint = useResource('console-' + (name || port), async () => {
    if (!available || !name) return null;
    const [devicePort, scheme, path] = (
      await execOk('/usr/libexec/openwrt-panel-service', ['console-address', name])
    )
      .trim()
      .split('\n');
    return consoleAddress(location.hostname, devicePort, scheme === 'https', path || '/')
      ? { port: devicePort, secure: scheme === 'https', basePath: path || '/' }
      : null;
  });
  if (name && available && endpoint.busy && !endpoint.data)
    return (
      <Tile icon={IconGlobe} title={tr('内置管理界面')}>
        <Loading />
      </Tile>
    );
  const resolved = { ...props, port, basePath, ...endpoint.data };
  return (
    <ConsoleFrame key={[name, resolved.port, resolved.secure, resolved.basePath].join('/')} {...resolved} />
  );
}
export function useConsoleReturn(open, onReturn) {
  useEffect(() => {
    if (!open || !onReturn) return;
    const visible = () => { if (!document.hidden) onReturn(); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [open,onReturn]);
}

function ConsoleFrame({
  page,
  port,
  secure = false,
  running,
  fixed = false,
  available = true,
  basePath = '/',
  onReturn,
}) {
  const [listenPort, setPort] = useState(String(port)),
    [protocol, setProtocol] = useState(secure ? 'https' : 'http'),
    [path, setPath] = useState(basePath),
    [open, setOpen] = useState(''),
    [serial, refresh] = useState(0);
  useConsoleReturn(open,onReturn);
  const href = consoleAddress(location.hostname, listenPort, protocol === 'https', path);
  const mixed = location.protocol === 'https:' && protocol === 'http:';
  const ready = available && running !== false && href && !mixed && new URL(href).origin !== location.origin;
  return (
    <Tile icon={IconGlobe} title={fixed ? tr('网页终端') : tr('内置管理界面')}>
      <p className="tile__note">{tr(features[page.id])}</p>
      {
        <>
          <FormRow label={tr('管理端口')}>
            <Input
              numeric
              value={listenPort}
              onChange={(v) => {
                setOpen('');
                setPort(v);
              }}
            />
          </FormRow>
          <FormRow label={tr('访问协议')}>
            <Select
              value={protocol}
              options={['http', 'https']}
              onChange={(v) => {
                setOpen('');
                setProtocol(v);
              }}
            />
          </FormRow>
          <FormRow label={page.id === 'lucky' ? tr('安全入口路径') : tr('入口路径')}>
            <Input
              value={path}
              onChange={(v) => {
                setOpen('');
                setPath(v);
              }}
            />
          </FormRow>
        </>
      }
      {__PANEL_SIMULATOR__ && (
        <p className="tile__note">{tr('开发预览连接本机相应端口的插件。登录由插件处理。')}</p>
      )}
      {mixed && (
        <p role="status">
          {tr('当前面板使用 HTTPS。请使用启用了 TLS 的插件端口，或用设备的 HTTP 管理地址进入面板。')}
        </p>
      )}
      {running === false && <p className="tile__note">{tr('启动服务后可连接管理界面。')}</p>}
      <Toolbar>
        <Button
          disabled={!ready}
          onClick={() => {
            setOpen(href);
            refresh((n) => n + 1);
          }}
        >
          {open ? tr('重新连接') : tr('在面板中打开')}
        </Button>
        {open && <Button onClick={() => { setOpen(''); onReturn?.(); }}>{tr('关闭界面')}</Button>}
      </Toolbar>
      {open && !fixed && <p className="tile__note">{tr('打开独立控制台后，配置由插件管理。返回时可刷新查看设备状态。')}</p>}
      {open && ready && (
        <iframe
          className="plugin-frame"
          key={serial}
          src={open}
          title={tr('{0}管理界面', page.title)}
          referrerPolicy="no-referrer"
          sandbox="allow-forms allow-scripts allow-same-origin allow-downloads allow-modals allow-popups allow-popups-to-escape-sandbox"
          allow="clipboard-read; clipboard-write; fullscreen"
          allowFullScreen
        />
      )}
    </Tile>
  );
}
