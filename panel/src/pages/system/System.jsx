import { getLanguage, tr, msg, MessageError } from '../../i18n/language.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconClock, IconGear, IconLog, IconRefresh, IconDisk } from '../../components/icons.jsx';
import zones from '../../data/zoneinfo.json';

const zoneNames = Object.keys(zones);
import { useFeatures } from '../../lib/features.js';
import { callMany, describeError, unwrap } from '../../lib/ubus.js';
import { execOk } from '../../lib/fs.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { findSection } from '../../lib/uci.js';
import { host, hostname, port, uinteger } from '../../lib/validate.js';
import {
  Button,
  DynamicList,
  Empty,
  FormRow,
  IconButton,
  Input,
  Loading,
  ReadError,
  Segmented,
  Select,
  TextArea,
  Toggle,
} from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';

const defaultServers = [0, 1, 2, 3].map((i) => i + '.openwrt.pool.ntp.org');
const titles = { general: '常规设置', logging: '日志', timesync: '时间同步', zram: '压缩内存' };
const icons = { general: IconGear, logging: IconLog, timesync: IconClock, zram: IconDisk };
const logLevels = [
  ['8', '调试'],
  ['7', '信息'],
  ['6', '通知'],
  ['5', '警告'],
  ['4', '错误'],
  ['3', '严重'],
  ['2', '警报'],
  ['1', '紧急'],
];
function validateSystem(data, base) {
  const row = findSection(data.system, '@system[0]'),
    errors = {};
  if (!row) return errors;
  if (!hostname(row.hostname ?? '')) errors.hostname = tr('填写有效的主机名。');
  if (
    row.zonename !== findSection(base?.system, '@system[0]')?.zonename &&
    !Object.hasOwn(zones, (row.zonename || 'UTC').replaceAll(' ', '_'))
  )
    errors.zonename = tr('从时区列表中选择一项。');
  if (row.log_size && !uinteger(row.log_size)) errors.log_size = tr('填写非负整数。');
  if (row.zram_size_mb && !uinteger(row.zram_size_mb)) errors.zram_size_mb = tr('填写非负整数。');
  if (row.log_ip && !host(row.log_ip)) errors.log_ip = tr('填写主机名或 IP 地址。');
  if (row.log_port && !port(row.log_port)) errors.log_port = tr('端口范围为 0 至 65535。');
  const ntp = findSection(data.system, 'ntp');
  if (ntp?.enabled !== '0' && [ntp?.server ?? []].flat().some((v) => !host(v)))
    errors.server = tr('每一项都需要有效的主机名或 IP 地址。');
  return errors;
}
function RouterClock({ clock, zone, style, cycle }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  const instant = new Date(clock.epoch * 1000 + Math.max(0, now - clock.readAt));
  const format = {
    dateStyle: 'medium',
    timeStyle: style === '1' ? 'full' : 'long',
    hourCycle: cycle || undefined,
  };
  let text;
  try {
    text = new Intl.DateTimeFormat(getLanguage(), { ...format, timeZone: zone.replaceAll(' ', '_') }).format(
      instant,
    );
  } catch {
    text = new Intl.DateTimeFormat(getLanguage(), { ...format, timeZone: 'UTC' }).format(instant);
  }
  return (
    <time className="hero-num hero-num--sm system-time" dateTime={instant.toISOString()}>
      {text}
    </time>
  );
}
export function System({ tab = 'general' }) {
  const features = useFeatures(),
    { toast } = useFeedback();
  const [runtime, setRuntime] = useState(null),
    [runtimeError, setRuntimeError] = useState(null),
    [busy, setBusy] = useState('');
  const serial = useRef(0);
  const loadRuntime = useCallback(async () => {
    const n = ++serial.current;
    try {
      const [clock, network, services] = await callMany([
        ['file', 'exec', { command: '/bin/date', params: ['+%s'] }],
        ['network.interface', 'dump', {}],
        ['rc', 'list', { name: 'sysntpd' }],
      ]);
      const stamp = unwrap(clock);
      if (stamp.code !== 0 || !/^\d+$/.test(stamp.stdout?.trim() || ''))
        throw new MessageError('无法读取路由器时间。检查连接后重试。');
      const data = {
        clock: { epoch: Number(stamp.stdout), readAt: Date.now() },
        networks: unwrap(network).interface.map((i) => i.interface),
        ntpEnabled: Boolean(Number(unwrap(services).sysntpd?.enabled)),
      };
      if (n === serial.current) {
        setRuntime(data);
        setRuntimeError(null);
      }
    } catch (e) {
      if (n === serial.current) setRuntimeError(e);
    }
  }, []);
  useEffect(() => {
    loadRuntime();
    return () => {
      serial.current++;
    };
  }, [loadRuntime]);
  const form = useUciForm(['system'], {
    page: 'system',
    validate: validateSystem,
    onApplied: async (edits) => {
      if (
        edits.some(
          (e) =>
            e.section === 'ntp' &&
            (e.kind === 'add' ||
              (e.kind === 'set' && ('enabled' in e.values || e.unset.includes('enabled')))),
        )
      ) {
        await execOk('/etc/init.d/sysntpd', ['enable']);
      }
      await loadRuntime();
    },
  });
  const refresh = () => {
    form.reload();
    loadRuntime();
  };
  const sys = form.sections('system', 'system')[0];
  const ntp = form.sections('system', 'timeserver').find((s) => s['.name'] === 'ntp');
  const id = sys?.['.name'];
  const get = (k, fallback = '') => form.get('system', id, k) ?? fallback;
  const set = (k, v) => form.set(id, k, v);
  const field = (k, label, control, hint, section = id) => (
    <FormRow
      key={k}
      field={k}
      label={label}
      hint={hint}
      error={form.errors[k]}
      changed={form.changed('system', section, k)}
    >
      {control}
    </FormRow>
  );
  const input = (k, label, props = {}) =>
    field(k, label, <Input {...props} value={get(k)} onChange={(v) => set(k, v)} />);
  const select = (k, label, options, fallback) =>
    field(k, label, <Select value={get(k, fallback)} options={options} onChange={(v) => set(k, v)} />);
  const onNtp = Boolean(
    ntp &&
    ntp.enabled !== '0' &&
    (runtime?.ntpEnabled ||
      form.changed('system', 'ntp', 'enabled') ||
      form.edits.some((e) => e.section === 'ntp' && e.kind === 'add')),
  );
  function enableNtp(v) {
    const original = findSection(form.base?.system, 'ntp');
    const initiallyOn = Boolean(runtime?.ntpEnabled && original && original.enabled !== '0');
    if (v === initiallyOn) {
      if (original) form.set('ntp', 'enabled', original.enabled);
      else if (ntp) form.remove('system', 'ntp');
      return;
    }
    if (!ntp && v) form.add('system', 'timeserver', { server: defaultServers }, 'ntp');
    else if (ntp)
      form.set('ntp', 'enabled', v ? (!runtime?.ntpEnabled && ntp.enabled == null ? '1' : null) : '0');
  }
  const nf = (k, label, control, hint) => field(k, label, control, hint, 'ntp');
  const ntoggle = (k, label, fallback = '0') =>
    nf(
      k,
      label,
      <Toggle checked={(ntp?.[k] ?? fallback) === '1'} onChange={(v) => form.set('ntp', k, v ? '1' : '0')} />,
    );
  const sync = async (kind) => {
    if (busy) return;
    setBusy(kind);
    try {
      if (kind === 'browser') await execOk('/bin/date', ['-s', '@' + Math.floor(Date.now() / 1000)]);
      else await execOk('/etc/init.d/sysntpd', ['restart']);
      await loadRuntime();
      toast(kind === 'browser' ? msg('已同步浏览器时间') : msg('已请求 NTP 同步'));
    } catch (e) {
      toast(() => describeError(e), 'error');
    } finally {
      setBusy('');
    }
  };
  const error = form.error || runtimeError;
  return (
    <>
      <div className="bento">
        <Tile
          icon={icons[tab] || IconGear}
          title={tr(titles[tab] || titles.general)}
          side={<IconButton icon={IconRefresh} label={tr('刷新系统设置')} busy={form.reading} onClick={refresh} />}
        >
          {error ? (
            <ReadError error={error} retry={refresh} />
          ) : form.loading || !runtime ? (
            <Loading />
          ) : !sys ? (
            <Empty>{tr('没有系统配置段')}</Empty>
          ) : (
            <>
              {tab === 'general' && (
                <>
                  <div className="frow">
                    <div className="frow__label">{tr('本地时间')}</div>
                    <div className="frow__control">
                      <RouterClock
                        clock={runtime.clock}
                        zone={get('zonename', 'UTC')}
                        style={get('clock_timestyle')}
                        cycle={get('clock_hourcycle')}
                      />
                      <div className="toolbar clock-actions">
                        <Button
                          busy={busy === 'browser'}
                          disabled={Boolean(busy)}
                          onClick={() => sync('browser')}
                        >
                          {tr('同步浏览器时间')}
                        </Button>
                        {features.sysntpd && runtime.ntpEnabled && (
                          <Button busy={busy === 'ntp'} disabled={Boolean(busy)} onClick={() => sync('ntp')}>
                            {tr('与 NTP 服务器同步')}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                  {input('hostname', tr('主机名'), { autoComplete: 'off' })}
                  {field(
                    'description',
                    tr('描述'),
                    <Input autoCapitalize="sentences" value={get('description')} onChange={(v) => set('description', v)} />,
                    tr('设备的简短说明，可留空。'),
                  )}
                  {field(
                    'notes',
                    tr('备注'),
                    <TextArea autoCapitalize="sentences" value={get('notes')} onChange={(v) => set('notes', v)} />,
                  )}
                  {field(
                    'zonename',
                    tr('时区'),
                    <Select
                      options={
                        Object.hasOwn(zones, get('zonename') || 'UTC') ? zoneNames : [get('zonename'), ...zoneNames]
                      }
                      value={get('zonename') || 'UTC'}
                      onChange={(v) => {
                        set('zonename', v);
                        set('timezone', zones[v]);
                      }}
                    />,
                  )}
                  {field(
                    'clock_timestyle',
                    tr('完整时区名称'),
                    <Toggle
                      checked={get('clock_timestyle') === '1'}
                      onChange={(v) => set('clock_timestyle', v ? '1' : null)}
                    />,
                  )}
                  {field(
                    'clock_hourcycle',
                    tr('时间格式'),
                    <Segmented
                      value={get('clock_hourcycle')}
                      options={[
                        ['', tr('默认')],
                        ['h12', tr('12 小时制')],
                        ['h23', tr('24 小时制')],
                      ]}
                      onChange={(v) => set('clock_hourcycle', v)}
                    />,
                  )}
                </>
              )}
              {tab === 'logging' && (
                <>
                  {input('log_size', tr('系统日志缓冲区（KiB）'), { placeholder: '128', numeric: true })}
                  {input('log_ip', tr('远程日志服务器'), { placeholder: '0.0.0.0', mono: true })}
                  {input('log_port', tr('远程日志端口'), { placeholder: '514', numeric: true })}
                  {field(
                    'log_proto',
                    tr('远程日志协议'),
                    <Segmented
                      value={get('log_proto', 'udp')}
                      onChange={(v) => set('log_proto', v)}
                      options={[
                        ['udp', 'UDP'],
                        ['tcp', 'TCP'],
                      ]}
                    />,
                  )}
                  {input('log_file', tr('系统日志文件'), { placeholder: '/tmp/system.log', mono: true })}
                  {select('conloglevel', tr('内核日志输出级别'), logLevels.map(([n, label]) => [n, tr(label)]), '8')}
                  {select(
                    'cronloglevel',
                    tr('计划任务日志级别'),
                    [
                      ['7', tr('正常')],
                      ['9', tr('禁用')],
                      ['5', tr('调试')],
                    ],
                    '7',
                  )}
                </>
              )}
              {tab === 'timesync' && (
                <>
                  {nf('enabled', tr('NTP 客户端'), <Toggle checked={onNtp} onChange={enableNtp} />)}
                  {onNtp && (
                    <>
                      {ntoggle('enable_server', tr('提供 NTP 服务'))}
                      {ntp?.enable_server === '1' &&
                        nf(
                          'interface',
                          tr('监听接口'),
                          <Select
                            value={ntp.interface || ''}
                            options={[['', tr('所有接口')], ...runtime.networks]}
                            onChange={(v) => form.set('ntp', 'interface', v)}
                          />,
                        )}
                      {ntoggle('use_dhcp', tr('使用 DHCP 提供的时间服务器'), '1')}
                      {nf(
                        'server',
                        tr('上游 NTP 服务器'),
                        <DynamicList
                          values={[ntp.server ?? []].flat()}
                          label={tr('上游时间服务器')}
                          onChange={(v) => form.set('ntp', 'server', v)}
                        />,
                      )}
                    </>
                  )}
                </>
              )}
              {tab === 'zram' && (
                <>
                  {input('zram_size_mb', tr('压缩内存大小（MB）'), { numeric: true, placeholder: '16' })}
                  {select('zram_comp_algo', tr('压缩算法'), ['lzo', 'lz4', 'zstd'], 'lzo')}
                </>
              )}
            </>
          )}
        </Tile>
      </div>
      <SaveBar form={form} />
    </>
  );
}
