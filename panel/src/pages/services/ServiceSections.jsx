import { tr } from '../../i18n/language.js';
import { useState } from 'react';
import { Button, FormRow, Input, More, Password, Select, DynamicList } from '../../ui/Fields.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { labelTabs } from '../../lib/formSchema.js';
import { Single } from '../network/Settings.jsx';

export const sectionTitles = {
  ...labelTabs,
  global: '全局设置',
  info: '信息',
  basic: '基本设置',
  timer: '更新周期',
  adv_chain: '防火墙链',
  adv_set: '地址集合',
  adv_log: '日志',
  adv_email: '邮件通知',
  feeds: '订阅源',
  main: '检测参数',
  led_control: 'LED 指示灯',
  reboot_device: '自动重启',
  restart_network: '恢复网络',
  restart_modem: '恢复调制解调器',
  public_ip: '公网地址',
  email: '邮件通知',
  telegram: 'Telegram 通知',
  user_scripts: '状态变化脚本',
  regular_script: '定时脚本',
};
export function SingleGroup({ group, form, config, icon, options }) {
  const tabs = [...new Set(group.defs.map((f) => f.tab || 'general'))];
  const [selected, select] = useState(tabs[0]);
  const active = tabs.includes(selected) ? selected : tabs[0];
  return (
    <>
      {tabs.length > 1 && (
        <Tile icon={icon} title={tr('{0}分组', tr(group.title))}>
          <FormRow label={tr('设置分组')}>
            <Select value={active} onChange={select} options={tabs.map((t) => [t, tr(sectionTitles[t] || t)])} />
          </FormRow>
        </Tile>
      )}
      <Single
        {...group}
        title={tr(group.title)}
        options={options}
        icon={icon}
        config={config}
        form={form}
        all={group.defs}
        defs={group.defs.filter((f) => (f.tab || 'general') === active)}
        rows={
          group.name ? form.sections(config, group.type).filter((r) => r['.name'] === group.name) : undefined
        }
      />
    </>
  );
}
export function ExtraSettings({ form, config, groups, icon }) {
  const rows = form.sections(config);
  const [id, choose] = useState(''),
    [key, setKey] = useState(''),
    [kind, setKind] = useState('option'),
    [value, setValue] = useState(''),
    [list, setList] = useState([]);
  const row = rows.find((r) => r['.name'] === id) || rows[0];
  if (!row) return null;
  const known = new Set(
    groups
      .filter(
        (g) =>
          g.type === row['.type'] && (!g.name || g.name === row['.name']) && (!g.filter || g.filter(row)),
      )
      .flatMap((g) => g.defs.map((f) => f.ucioption || f.key)),
  );
  const extras = Object.keys(row).filter((k) => !k.startsWith('.') && !known.has(k));
  return (
    <Tile icon={icon} title={tr('扩展选项')}>
      <More title={tr('管理此版本的附加 UCI 字段')}>
        <FormRow label={tr('配置段')}>
          <Select
            value={row['.name']}
            onChange={choose}
            options={rows.map((r) => [r['.name'], r['.type'] + ' · ' + r['.name']])}
          />
        </FormRow>
        {extras.map((k) => (
          <FormRow key={k} label={k}>
            {Array.isArray(row[k]) ? (
              <DynamicList label={k} values={row[k]} onChange={(v) => form.set(config, row['.name'], k, v)} />
            ) : /secret|token|pass|credential|key/i.test(k) ? (
              <Password value={row[k]} onChange={(v) => form.set(config, row['.name'], k, v)} />
            ) : (
              <Input value={row[k]} onChange={(v) => form.set(config, row['.name'], k, v)} />
            )}
          </FormRow>
        ))}
        <FormRow label={tr('新选项名称')}>
          <Input value={key} onChange={setKey} />
        </FormRow>
        <FormRow label={tr('值的类型')}>
          <Select
            value={kind}
            onChange={setKind}
            options={[
              ['option', tr('单值')],
              ['list', tr('列表')],
            ]}
          />
        </FormRow>
        <FormRow label={tr('选项值')}>
          {kind === 'list' ? (
            <DynamicList label={tr('选项值')} values={list} onChange={setList} />
          ) : (
            <Input value={value} onChange={setValue} />
          )}
        </FormRow>
        <Button
          disabled={
            !/^[a-zA-Z0-9_]+$/.test(key) ||
            known.has(key) ||
            Object.hasOwn(row, key) ||
            !(kind === 'list' ? list.length : value.length)
          }
          onClick={() => {
            form.set(config, row['.name'], key, kind === 'list' ? list : value);
            setKey('');
            setList([]);
            setValue('');
          }}
        >
          {tr('添加选项')}
        </Button>
      </More>
    </Tile>
  );
}
