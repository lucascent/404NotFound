// What can be set on a tile: which figures, services, targets or actions it shows, the interface
// a traffic tile follows, how much of the log it shows.
import { tr } from '../../i18n/language.js';
import { useState } from 'react';
import { Button, FormRow, Segmented, Select } from '../../ui/Fields.jsx';
import { Dialog } from '../../ui/Feedback.jsx';
import { ACTION_ITEMS, STAT_ITEMS } from '../../lib/overview/catalog.js';
import { actionAvailable } from '../../lib/overview/hardware.js';
import { useSource } from '../../lib/overview/sources.js';
import { TILES } from './registry.js';
import { liveRate, setLiveRate } from '../../lib/liveRate.js';
import { LiveRatePicker } from '../../ui/LiveRatePicker.jsx';
import { STAT_LABEL, statsOf, ACTIONS, actionsOf } from './tiles/system.jsx';
import { serviceTitle, servicesOf } from './tiles/services.jsx';

const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Pills to tick, up to `max`; the order of the options is kept.
function Choices({ options, value, onChange, max }) {
  const full = value.length >= max;
  return (
    <div className="choice-grid">
      {options.map(([key, label]) => {
        const on = value.includes(key);
        return (
          <label key={key}>
            <input
              type="checkbox"
              checked={on}
              disabled={!on && full}
              onChange={(e) => {
                const next = e.target.checked ? [...value, key] : value.filter((v) => v !== key);
                onChange(options.map(([k]) => k).filter((k) => next.includes(k)));
              }}
            />
            {label}
          </label>
        );
      })}
    </div>
  );
}

function Interfaces({ value, onChange }) {
  const dump = useSource('netdump');
  const names = (dump.value || []).map((i) => i.interface).filter((n) => n !== 'loopback');
  return (
    <FormRow label={tr('接口')} hint={tr('默认跟随外网接口')}>
      <Select value={value || ''} onChange={onChange} options={[['', tr('外网（默认）')], ...names.map((n) => [n, n])]} />
    </FormRow>
  );
}

export default function TileSettings({ tile, caps, onSave, onClose }) {
  const type = tile.type;
  const start = (() => {
    switch (type) {
      case 'stats':
        return statsOf(tile, caps);
      case 'services':
        return servicesOf(tile, caps);
      case 'actions':
        return actionsOf(tile, caps);
      case 'latency':
        return tile.opts?.targets?.length ? tile.opts.targets : (caps.targets || []).slice(0, 4);
      case 'traffic':
        return tile.opts?.iface || '';
      case 'events':
        return tile.opts?.level || 'warning';
      default:
        return null;
    }
  })();
  const [value, setValue] = useState(start);
  // The traffic chart's pace is the panel's live-chart pace (shared with 实时信息), applied on save.
  const [rate, setRate] = useState(liveRate);
  const dirty = (Array.isArray(value) ? !sameList(value, start) : value !== start) || rate !== liveRate();
  const opts = () => {
    switch (type) {
      case 'stats':
      case 'services':
      case 'actions':
        return { items: value };
      case 'latency':
        return { targets: value };
      case 'traffic':
        return value ? { iface: value } : {};
      case 'events':
        return value === 'warning' ? {} : { level: value };
      default:
        return {};
    }
  };
  let body = null;
  let note = null;
  if (type === 'stats') {
    const can = (id) => (id === 'temp' ? caps.sensors : id === 'conns' ? caps.conntrack : id === 'latency' ? caps.latency : true) !== false;
    const options = STAT_ITEMS.filter((id) => can(id) || start.includes(id)).map((id) => [id, STAT_LABEL[id]()]);
    body = <Choices options={options} value={value} onChange={setValue} max={7} />;
    note = tr('最多选 7 项，按这里的顺序排列。');
  } else if (type === 'services') {
    body = <Choices options={(caps.serviceList || []).map((s) => [s, serviceTitle(s)])} value={value} onChange={setValue} max={8} />;
    note = tr('最多选 8 个。');
  } else if (type === 'actions') {
    body = <Choices options={ACTION_ITEMS.filter((id) => actionAvailable(caps, id)).map((id) => [id, ACTIONS[id].label()])} value={value} onChange={setValue} max={ACTION_ITEMS.length} />;
  } else if (type === 'latency') {
    body = <Choices options={(caps.targets || []).map((t) => [t, t])} value={value} onChange={setValue} max={4} />;
    note = tr('探测目标在“实时信息 › 历史统计”里设置。最多选 4 个。');
  } else if (type === 'traffic')
    body = (
      <>
        <Interfaces value={value} onChange={setValue} />
        <FormRow stack label={tr('刷新间隔')} hint={tr('所有实时图表共用，只保存在这个浏览器')}>
          <LiveRatePicker value={rate} onChange={setRate} />
        </FormRow>
      </>
    );
  else if (type === 'events')
    body = (
      <Segmented
        label={tr('显示')}
        value={value}
        onChange={setValue}
        options={[
          ['warning', tr('错误和警告')],
          ['error', tr('只看错误')],
        ]}
      />
    );
  const empty = Array.isArray(value) && !value.length;
  return (
    <Dialog
      title={tr('设置“{0}”', TILES[type].title())}
      compact
      dirty={dirty}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{tr('取消')}</Button>
          <Button variant="primary" disabled={empty} onClick={() => {
              if (type === 'traffic') setLiveRate(rate);
              onSave(opts());
            }}
          >
            {tr('确定')}
          </Button>
        </>
      }
    >
      {note && <p className="tile__note">{note}</p>}
      {body}
      {empty && <p className="tile__note">{tr('至少选一项。')}</p>}
    </Dialog>
  );
}
