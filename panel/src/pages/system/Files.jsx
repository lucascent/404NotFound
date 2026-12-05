import { tr, msg, MessageError } from '../../i18n/language.js';
import { useEffect, useState } from 'react';
import { readFile, writeFile } from '../../lib/fs.js';
import { blockNavigation } from '../../lib/route.js';
import { Button, Loading, ReadError, TextArea, Toolbar } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Refresh, useAction, useResource } from '../PageTools.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { IconUpload } from '../../components/icons.jsx';

export async function readOptional(path) {
  try {
    return await readFile(path);
  } catch (e) {
    if (e.code === 4) return '';
    throw e;
  }
}
export function FileEditor({ page, title, path, mode, afterSave, children }) {
  const res = useResource(path, () => readOptional(path)),
    action = useAction(),
    { confirm } = useFeedback(),
    [draft, setDraft] = useState(null);
  const dirty = draft != null && draft !== res.data;
  useEffect(() => {
    if (!dirty) return;
    const stop = blockNavigation(() =>
      confirm({ title: msg('放弃文件更改？'), body: path, action: msg('放弃并离开'), danger: true }),
    );
    const unload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', unload);
    return () => {
      stop();
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty, path, confirm]);
  const save = () =>
    action.run(async () => {
      if ((await readOptional(path)) !== res.data) throw new MessageError('文件已经更改。请刷新后再编辑。');
      const data = draft.replace(/\r\n/g, '\n');
      await writeFile(path, data && !data.endsWith('\n') ? data + '\n' : data, mode);
      if (afterSave) await afterSave();
      setDraft(null);
      res.refresh();
    }, msg('文件已保存'));
  return (
    <Tile icon={page.icon} title={title} side={<Refresh resource={res} />}>
      {res.error ? (
        <ReadError error={res.error} retry={res.refresh} />
      ) : res.data == null ? (
        <Loading />
      ) : (
        <>
          <TextArea
            code
            aria-label={path}
            value={draft ?? res.data}
            onChange={setDraft}
            spellCheck={false}
          />
          <Toolbar>
            <Button variant="primary" disabled={!dirty || action.busy} busy={action.busy} onClick={save}>
              {tr('保存')}
            </Button>
            {dirty && <Button onClick={() => setDraft(null)}>{tr('撤销更改')}</Button>}
          </Toolbar>
          {children}
        </>
      )}
    </Tile>
  );
}
// Picking a file starts the upload at once, so this is a button, not the browser's
// "choose / no file chosen" pair. Files can also be dropped on it.
export function UploadField({ label, hint, accept, onFile, disabled, zone }) {
  const [over, setOver] = useState(false);
  return (
    <label
      className={zone ? 'upload-field upload-zone' : 'sbtn upload-field'}
      data-over={over ? '' : undefined}
      aria-disabled={disabled || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled && e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
      }}
    >
      {zone ? (
        <>
          <span className="upload-zone__icon">
            <IconUpload size={21} />
          </span>
          <b>{label}</b>
          {hint && <small>{hint}</small>}
        </>
      ) : (
        <>
          <IconUpload size={15} />
          <span>{label}</span>
        </>
      )}
      <input
        className="sr-only"
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </label>
  );
}
