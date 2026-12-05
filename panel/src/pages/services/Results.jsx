import { tr, MessageError } from '../../i18n/language.js';
import { useState } from 'react';
import { Button, FormRow, Select } from '../../ui/Fields.jsx';
import { Chart } from '../../ui/Chart.jsx';
import { DataTable, useAction } from '../PageTools.jsx';
import { download } from '../../lib/fs.js';
import { UploadField } from '../system/Files.jsx';

async function flentResult(file) {
  if (file.size > 32 * 1024 * 1024) throw new MessageError('结果文件超过 32 MiB。');
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer()),
    compressed = magic[0] === 31 && magic[1] === 139;
  const stream = compressed ? file.stream().pipeThrough(new DecompressionStream('gzip')) : file.stream();
  const reader = stream.getReader(),
    decoder = new TextDecoder();
  let text = '',
    size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 64 * 1024 * 1024) {
        await reader.cancel();
        throw new MessageError('解压后的结果超过 64 MiB。');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  const data = JSON.parse(text + decoder.decode());
  if (!Array.isArray(data.x_values) || !data.results || !Object.values(data.results).some(Array.isArray))
    throw new MessageError('文件中未找到 Flent 时间序列。');
  return data;
}
function Trace({ data, series }) {
  const valid = data.results[series]
    .map((v, i) => [data.x_values[i], v])
    .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
  if (valid.length < 2) return <p>{tr('此序列没有有效样本。')}</p>;
  const values = valid.map(([, v]) => v);
  const [lo, hi, sum] = values.reduce(([a, b, c], v) => [Math.min(a, v), Math.max(b, v), c + v], [Infinity, -Infinity, 0]);
  return (
    <>
      <Chart
        series={[{ label: series, values }]}
        at={valid.map(([t]) => t)}
        xFormat={(t) => t.toFixed(1) + ' s'}
        legend={false}
        height={180}
      />
      <p>
        {tr('{0} 个样本 · 最小 {1} · 平均 {2} · 最大 {3}', valid.length, lo.toFixed(2), (sum / valid.length).toFixed(2), hi.toFixed(2))}
      </p>
    </>
  );
}
export function FlentViewer({ path }) {
  const [data, setData] = useState(null),
    [choice, choose] = useState(''),
    action = useAction();
  const series = Object.keys(data?.results || {}).filter((k) => Array.isArray(data.results[k])),
    selected = series.includes(choice) ? choice : series[0];
  return (
    <div className="plugin-result">
      {path && (
        <Button
          busy={action.busy}
          onClick={() =>
            action.run(async () => setData(await flentResult(await download(path, path.split('/').at(-1)))))
          }
        >
          {tr('查看结果曲线')}
        </Button>
      )}
      <UploadField
        label={tr('打开本地 Flent 结果')}
        accept=".gz,.flent,.json,.flent.gz"
        disabled={action.busy}
        onFile={(f) => action.run(async () => setData(await flentResult(f)))}
      />
      {data && (
        <>
          <FormRow label={tr('数据序列')}>
            <Select value={selected} options={series} onChange={choose} />
          </FormRow>
          <Trace {...{ data }} series={selected} />
        </>
      )}
    </div>
  );
}
export function EveViewer({ load }) {
  const [rows, set] = useState(null),
    [type, choose] = useState(''),
    action = useAction();
  return (
    <div>
      <Button
        busy={action.busy}
        onClick={() =>
          action.run(async () => {
            const text = await load();
            const events = [];
            for (const line of text.split('\n')) {
              try {
                const v = JSON.parse(line);
                events.push({
                  id: events.length,
                  time: v.timestamp,
                  type: v.event_type,
                  source: v.src_ip,
                  dest: v.dest_ip,
                  detail: v.alert?.signature || v.dns?.rrname || v.app_proto || v.proto,
                });
              } catch {
                /* the first bounded log line may be partial */
              }
            }
            set(events);
          })
        }
      >
        {tr('查看事件')}
      </Button>
      {rows && (
        <>
          <FormRow label={tr('事件类型')}>
            <Select
              value={type}
              onChange={choose}
              options={[['', tr('全部')], ...new Set(rows.map((r) => r.type).filter(Boolean))]}
            />
          </FormRow>
          <DataTable
            rows={rows.filter((r) => !type || r.type === type)}
            cols={[
              ['time', tr('时间')],
              ['type', tr('类型')],
              ['source', tr('源地址')],
              ['dest', tr('目标地址')],
              ['detail', tr('事件')],
            ]}
          />
        </>
      )}
    </div>
  );
}
