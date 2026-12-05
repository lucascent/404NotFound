import { tr, msg, MessageError } from '../../i18n/language.js';
import { useEffect, useRef, useState } from 'react';
import { call } from '../../lib/ubus.js';
import { download, exec, execOk, readFile, upload } from '../../lib/fs.js';
import { temporaryUpload } from '../../lib/transfers.js';
import { bytes } from '../../lib/format.js';
import { Badge, Button, FormRow, More, Toggle, Toolbar } from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { useDeviceTask, WaitForDevice } from '../../ui/deviceTask.jsx';
import { Tile, Rows, Meter } from '../../ui/Tile.jsx';
import { Refresh, Resource, saveBlob, useAction, useResource } from '../PageTools.jsx';
import { FileEditor, UploadField } from './Files.jsx';

const removeFile = (path) => call('file', 'remove', { path }).catch(() => {});
export default function Flash({ page, tab }) {
  const action = useAction(),
    { confirm, toast } = useFeedback(),
    [task, begin] = useDeviceTask();
  const [backup, setBackup] = useState(null),
    [restored, setRestored] = useState(false),
    [image, setImage] = useState(null),
    [progress, setProgress] = useState(null),
    [keep, setKeep] = useState(true),
    [skip, setSkip] = useState(false),
    [pkgs, setPkgs] = useState(false);
  const files = useRef(new Set()),
    current = useRef(true);
  useEffect(() => {
    current.current = true;
    const paths = files.current;
    return () => {
      current.current = false;
      for (const path of paths) removeFile(path);
      paths.clear();
    };
  }, []);
  const release = (path) => {
    if (path) {
      files.current.delete(path);
      return removeFile(path);
    }
  };
  const overlay = useResource('overlay', async () =>
    /(?:^|\n)\S+\s+\/(?:overlay\s|rom\s)|\soverlay\s/.test(await readFile('/proc/mounts')),
  );
  const restart = () =>
    action.run(async () => {
      if (
        await confirm({
          title: msg('重启路由器？'),
          body: msg('网络连接会中断约 1 分钟。'),
          action: msg('重启'),
          danger: true,
        })
      )
        await begin('reboot', () => call('system', 'reboot', {}, { checkSession: false }));
    });
  const handleUpload = (f, firmware) =>
    action.run(async () => {
      const previous = firmware ? image?.path : backup?.path;
      await release(previous);
      setProgress(0);
      if (firmware) setImage(null);
      else setBackup(null);
      const path = temporaryUpload(firmware ? 'bin' : 'tar.gz');
      files.current.add(path);
      try {
        const response = await upload(path, f, { onProgress: setProgress });
        if (!current.current) {
          await release(path);
          return;
        }
        if (response.size !== f.size) throw new MessageError('上传文件大小不一致。');
        if (firmware) {
          const [check, test, digest] = await Promise.all([
            call('system', 'validate_firmware_image', { path }),
            exec('/sbin/sysupgrade', ['--test', path]),
            execOk('/usr/bin/sha256sum', [path]),
          ]);
          const sha = digest.trim().split(/\s+/)[0];
          const valid =
            /^[a-f0-9]{64}$/i.test(sha) &&
            (!response.sha256sum || response.sha256sum === sha) &&
            Boolean(check.valid) &&
            test.code === 0;
          setKeep(check.allow_backup !== false);
          setSkip(false);
          setPkgs(false);
          setImage({
            path,
            name: f.name,
            size: f.size,
            sha,
            valid,
            allow: check.allow_backup !== false,
            reason: valid ? tr('校验通过') : test.stderr || tr('设备拒绝了此映像或校验和不一致。'),
          });
        } else {
          const output = await execOk('/bin/tar', ['-tzf', path]);
          if (
            !output.trim() ||
            output.split('\n').some((n) => n.startsWith('/') || n.split('/').includes('..'))
          )
            throw new MessageError('备份内含无效的文件路径。');
          setBackup({ path, name: f.name, output });
        }
      } catch (e) {
        await release(path);
        throw e;
      } finally {
        setProgress(null);
      }
    });
  const restore = () =>
    action.run(async () => {
      if (
        !(await confirm({
          title: msg('恢复此备份？'),
          body: msg('{0} 将覆盖设备上的对应配置。', backup.name),
          action: msg('恢复备份'),
          danger: true,
        }))
      )
        return;
      await execOk('/usr/libexec/openwrt-panel-restore-backup', [backup.path]);
      await release(backup.path);
      setBackup(null);
      setRestored(true);
      toast(msg('备份已恢复，重启后生效。'), 'success');
    });
  const reset = () =>
    action.run(async () => {
      if (
        !(await confirm({
          title: msg('恢复出厂设置？'),
          body: msg('将清除本机配置、密码和已安装的软件包。'),
          action: msg('继续'),
          danger: true,
        }))
      )
        return;
      if (
        await confirm({
          title: msg('确认清除并重启？'),
          body: msg('此操作无法撤销。'),
          action: msg('清除并重启'),
          danger: true,
        })
      )
        await begin('reset', () => execOk('/sbin/firstboot', ['-r', '-y']), true);
    });
  const flash = () =>
    action.run(async () => {
      if (
        !image?.valid ||
        !(await confirm({
          title: msg('确认刷写固件？'),
          body: msg('{0} 将写入闪存，大约需要几分钟，期间请勿断电。', image.name),
          action: msg('刷写固件'),
          danger: true,
        }))
      )
        return;
      const digest = (await execOk('/usr/bin/sha256sum', [image.path])).split(/\s+/)[0];
      if (digest !== image.sha) throw new MessageError('上传文件已经更改，请重新上传并校验。');
      const flags = !keep ? ['-n'] : [...(skip ? ['-u'] : []), ...(pkgs ? ['-k'] : [])];
      await begin('firmware', () => execOk('/sbin/sysupgrade', [...flags, image.path]), !keep);
      files.current.delete(image.path);
    });
  return (
    <div className="bento">
      {page.id === 'reboot' ? (
        <Tile icon={page.icon} title={tr('重启路由器')}>
          <div className="empty">
            <span className="empty__icon">
              <page.icon size={23} />
            </span>
            <p>{tr('重启大约需要 1 分钟，期间网络会中断。')}</p>
            <Button variant="solid-danger" onClick={restart} disabled={action.busy}>
              {tr('重启')}
            </Button>
          </div>
        </Tile>
      ) : tab === 'files' ? (
        <BackupFiles page={page} />
      ) : tab === 'firmware' ? (
        <Tile icon={page.icon} title={tr('刷写固件')}>
          <UploadField
            zone
            label={tr(image ? '重新选择固件文件' : '选择或拖入固件文件')}
            hint={tr('支持 sysupgrade 映像。上传后先校验，确认前不会写入闪存。')}
            onFile={(f) => handleUpload(f, true)}
            disabled={action.busy}
          />
          {image && (
            <>
              <Rows
                rows={[
                  [tr('文件名'), image.name],
                  [tr('大小'), bytes(image.size)],
                  ['SHA256', <span className="mono wrap">{image.sha}</span>],
                  [tr('校验结果'), image.reason],
                ]}
              />
              {image.valid && (
                <>
                  <FormRow label={tr('保留配置')}>
                    <Toggle checked={keep} disabled={!image.allow} onChange={setKeep} />
                  </FormRow>
                  {keep && (
                    <>
                      <FormRow label={tr('跳过与 /rom 相同的文件')}>
                        <Toggle checked={skip} onChange={setSkip} />
                      </FormRow>
                      <FormRow label={tr('包含已安装软件包清单')}>
                        <Toggle checked={pkgs} onChange={setPkgs} />
                      </FormRow>
                    </>
                  )}
                </>
              )}
              <Button variant="solid-danger" disabled={!image.valid || action.busy} onClick={flash}>
                {tr('刷写固件')}
              </Button>
            </>
          )}
        </Tile>
      ) : (
        <Tile icon={page.icon} title={tr('备份与恢复')}>
          <div className="cards">
            <div className="card">
              <h3>{tr('下载备份')}</h3>
              <p>{tr('导出配置文件和备份清单中的文件。')}</p>
              <Button
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => saveBlob(await download('', '', true), 'openwrt-backup.tar.gz'))
                }
              >
                {tr('下载备份')}
              </Button>
            </div>
            <div className="card">
              <h3>{tr('恢复备份')}</h3>
              <p>{tr('上传之前导出的 .tar.gz 备份文件。')}</p>
              <UploadField
                accept=".gz,.tgz"
                label={tr('选择备份文件')}
                disabled={action.busy}
                onFile={(f) => handleUpload(f, false)}
              />
              {backup && (
                <>
                  <More title={backup.name}>
                    <pre className="logview">{backup.output}</pre>
                  </More>
                  <Button onClick={restore} disabled={action.busy}>
                    {tr('恢复备份')}
                  </Button>
                </>
              )}
              {restored && <Button onClick={restart}>{tr('立即重启')}</Button>}
            </div>
            {overlay.data && (
              <div className="card">
                <h3>{tr('恢复出厂设置')}</h3>
                <p>{tr('清除现有配置并重新启动。')}</p>
                <Button variant="danger" disabled={action.busy} onClick={reset}>
                  {tr('恢复出厂设置')}
                </Button>
              </div>
            )}
          </div>
        </Tile>
      )}
      {progress != null && (
        <Tile icon={page.icon} title={tr('上传进度')}>
          <Meter label={tr('上传')} value={progress} detail={Math.round(progress * 100) + '%'} />
        </Tile>
      )}
      {task && <WaitForDevice task={task} />}
    </div>
  );
}
function BackupFiles({ page }) {
  const res = useResource('backup-files', () => execOk('/sbin/sysupgrade', ['--list-backup']));
  return (
    <>
      <FileEditor
        page={page}
        title={tr('备份文件列表')}
        path="/etc/sysupgrade.conf"
        mode={420}
        afterSave={res.refresh}
      />
      <Tile icon={page.icon} title={tr('将包含的文件')} side={<Refresh resource={res} />}>
        <Resource resource={res}>{(text) => <pre className="logview">{text}</pre>}</Resource>
      </Tile>
    </>
  );
}
