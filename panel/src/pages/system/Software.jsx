import { tr } from '../../i18n/language.js';
import { useEffect, useRef, useState } from 'react';
import { exec, execOk, upload } from '../../lib/fs.js';
import { apkHelper as helper, packageCatalog as catalog } from '../../lib/packages.js';
import { call } from '../../lib/ubus.js';
import { bytes } from '../../lib/format.js';
import { IconPlus, IconRefresh, IconTrash } from '../../components/icons.jsx';
import { Badge, Button, FormRow, Select, Toolbar } from '../../ui/Fields.jsx';
import { Dialog } from '../../ui/Feedback.jsx';
import { Unfold } from '../../ui/Unfold.jsx';
import { Meter, Status, Tile } from '../../ui/Tile.jsx';
import { DataTable, Refresh, Resource, Search, useAction, useResource } from '../PageTools.jsx';
import { FileEditor, UploadField } from './Files.jsx';
import { temporaryUpload } from '../../lib/transfers.js';

const opLabel = { add: '安装', del: '删除', upgrade: '更新' };
const sources = [
  '/etc/apk/repositories',
  '/etc/apk/repositories.d/distfeeds.list',
  '/etc/apk/repositories.d/customfeeds.list',
];
export default function Software({ page, tab, initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery),
    [editSources, setSources] = useState(false),
    [path, setPath] = useState(sources[1]),
    [details, setDetails] = useState(null);
  useEffect(() => setQuery(initialQuery), [initialQuery]);
  const action = useAction(),
    staged = useRef(null);
  const clearUpload = () => {
    const path = staged.current;
    staged.current = null;
    if (path) return call('file', 'remove', { path }).catch(() => {});
  };
  useEffect(
    () => () => {
      void clearUpload();
    },
    [],
  );
  const close = () => {
    setDetails(null);
    void clearUpload();
  };
  const res = useResource('packages/' + tab, async () => {
    const [available, installed, upgradable, df] = await Promise.all([
      tab === 'installed' ? [] : catalog('available'),
      catalog('installed'),
      tab === 'updates' ? execOk(helper, ['updates']) : '',
      execOk('/bin/df', ['-kP', '/']),
    ]);
    const labels = new Map(installed.map((r) => [r.name + '-' + r.version, r.name]));
    const upgrades = new Set(
      upgradable
        .split('\n')
        .filter((l) => /\s<\s/.test(l))
        .map((l) => labels.get(l.trim().split(/\s+/)[0])),
    );
    const counts = df.trim().split('\n').at(-1).trim().split(/\s+/);
    return {
      available,
      installed,
      upgrades,
      total: Number(counts[1]) * 1024,
      used: Number(counts[2]) * 1024,
      free: Number(counts[3]) * 1024,
    };
  });
  const plan = async (op, name, display, dependency) => {
    const preview = await exec(helper, ['preview', op, name]);
    setDetails({
      op,
      name,
      display,
      dependency,
      preview: [preview.stdout, preview.stderr].filter(Boolean).join('\n'),
      allowed: preview.code === 0,
    });
  };
  const start = (op, r) => action.run(() => plan(op, r.name, r.name, r.depends));
  const apply = () =>
    action.run(async () => {
      const answer = await exec(helper, ['apply', details.op, details.name]);
      setDetails({
        ...details,
        output: answer,
        allowed: false,
      });
      res.refresh();
    });
  return (
    <div className="bento">
      <Tile icon={page.icon} title={tr('软件包存储')} side={<Refresh resource={res} />}>
        <Resource resource={res}>
          {(d) => (
            <Meter
              label={tr('可用空间')}
              value={d.free / d.total}
              detail={bytes(d.free) + ' / ' + bytes(d.total)}
            />
          )}
        </Resource>
        <Toolbar>
          <Button
            busy={action.busy}
            onClick={() =>
              action.run(async () => {
                const report = await execOk(helper, ['update']);
                setDetails({ display: tr('更新列表'), output: report || tr('软件包列表已更新') });
                res.refresh();
              })
            }
          >
            {tr('更新列表')}
          </Button>
          <UploadField
            label={tr('上传软件包')}
            accept=".apk"
            disabled={action.busy}
            onFile={(f) =>
              action.run(async () => {
                const name = temporaryUpload('apk');
                staged.current = name;
                try {
                  await upload(name, f);
                  if (staged.current !== name) {
                    await call('file', 'remove', { path: name });
                    return;
                  }
                  await plan('add', name, f.name, []);
                } catch (e) {
                  await clearUpload();
                  throw e;
                }
              })
            }
          />
          <Button aria-expanded={editSources} onClick={() => setSources(!editSources)}>{tr('配置软件源')}</Button>
        </Toolbar>
      </Tile>
      <Unfold open={editSources}>
        <div className="wide-tools">
          <Select aria-label={tr('软件源文件')} options={sources} value={path} onChange={setPath} />
        </div>
        <FileEditor key={path} page={page} title={tr('软件源')} path={path} mode={420} />
      </Unfold>
      <Tile icon={page.icon} title={page.tabs.find((t) => t.id === tab).title}>
        <Toolbar>
          <Search value={query} onChange={setQuery} />
        </Toolbar>
        <Resource resource={res}>
          {(d) => {
            const installed = new Set(d.installed.map((r) => r.name));
            const rows =
              tab === 'installed'
                ? d.installed
                : d.available.filter((r) =>
                    tab === 'updates' ? d.upgrades.has(r.name) : !installed.has(r.name),
                  );
            return (
              <DataTable
                rows={rows}
                query={query}
                rowKey={(r) => r.name + '@' + r.version}
                pageSize={100}
                paginateAt={100}
                cols={[
                  ['name', tr('包名')],
                  ['version', tr('版本'), { hideSmall: true, under: true }],
                  [
                    'installed-size',
                    tr('大小'),
                    { render: (r) => bytes(Number(r['installed-size'] || r.size || 0)) },
                  ],
                  ['description', tr('描述'), { hideSmall: true }],
                ]}
                actions={(r) => {
                  const op = tab === 'installed' ? 'del' : tab === 'updates' ? 'upgrade' : 'add';
                  return [
                    {
                      icon: op === 'del' ? IconTrash : op === 'add' ? IconPlus : IconRefresh,
                      primary: true,
                      danger: op === 'del',
                      label: tr(opLabel[op]) + ' ' + r.name,
                      onClick: () => start(op, r),
                    },
                  ];
                }}
              />
            );
          }}
        </Resource>
      </Tile>
      {details && (
        <Dialog
          wide
          title={[tr(opLabel[details.op]), details.display].filter(Boolean).join(' ')}
          onClose={action.busy ? undefined : close}
          footer={
            <>
              <Button disabled={action.busy} onClick={close}>
                {tr('关闭')}
              </Button>
              {details.allowed && (
                <Button
                  variant={details.op === 'del' ? 'solid-danger' : 'primary'}
                  busy={action.busy}
                  onClick={apply}
                >
                  {tr(({ add: '确认安装', del: '确认删除', upgrade: '确认更新' })[details.op])}
                </Button>
              )}
            </>
          }
        >
          {[details.dependency].flat().filter(Boolean).length > 0 && (
            <FormRow label={tr('依赖')}>
              <span className="badge-list">
                {[details.dependency].flat().filter(Boolean).map((d) => (
                  <Badge kind="mono" key={d}>{d}</Badge>
                ))}
              </span>
            </FormRow>
          )}
          <FormRow stack label={details.output ? tr('执行结果') : tr('变动预览')}>
            {details.output && typeof details.output !== 'string' ? (
              <Status up={details.output.code === 0} on={tr('已完成')} off={tr('执行失败 · {0}', details.output.code)} />
            ) : !details.output && !details.allowed ? (
              <Status up={false} off={tr('无法执行此操作')} />
            ) : null}
            <pre className="logview">
              {(typeof details.output === 'string'
                ? details.output
                : details.output
                  ? [details.output.stdout, details.output.stderr].filter(Boolean).join('\n')
                  : details.preview) || tr('无输出')}
            </pre>
          </FormRow>
        </Dialog>
      )}
    </div>
  );
}
