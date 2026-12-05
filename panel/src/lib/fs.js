import { msg } from '../i18n/language.js';
import { trackedWrite } from './historyActivity.js';
import { call, currentSession, UbusError } from './ubus.js';
export const readFile = async (path) => (await call('file', 'read', { path })).data;
export const writeFile = (path, data, mode) => trackedWrite(path, () => call('file', 'write', { path, data, mode }));
export const removeFile = path => trackedWrite(path, () => call('file', 'remove', { path }));
export const list = async (path) => (await call('file', 'list', { path })).entries;
export const stat = (path) => call('file', 'stat', { path });
export const exec = (command, params = [], env) =>
  call('file', 'exec', { command, params, env }, { timeout: 60000 });
export async function execOk(command, params) {
  const result = await exec(command, params);
  if (result.code !== 0)
    throw new UbusError(9, result.stderr || msg('退出码 {0}', result.code), '路由器未能完成操作。检查设置后重试。');
  // rpcd omits stdout when a successful command writes nothing.
  return result.stdout ?? '';
}
function cgiFields(fields) {
  const form = new FormData();
  const session = currentSession();
  if (!session) throw new UbusError(6);
  form.append('sessionid', session.sid);
  for (const [name, value] of fields) form.append(name, value);
  return form;
}
export async function upload(filename, file, { mode = '0600', onProgress } = {}) {
  const form = cgiFields([
    ['filename', filename],
    ['filemode', mode],
    ['filedata', file],
  ]);
  return trackedWrite(filename, () => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/cgi-bin/cgi-upload');
    xhr.responseType = 'json';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new UbusError(10));
    xhr.onload = () =>
      xhr.status === 200 && typeof xhr.response?.size === 'number' && !xhr.response.failure
        ? resolve(xhr.response)
        : reject(new UbusError(9, xhr.response?.message, '上传失败。检查文件后重试。'));
    xhr.send(form);
  }));
}
export async function download(path, filename, backup = false) {
  const form = cgiFields(
    backup
      ? []
      : [
          ['path', path],
          ['filename', filename],
          ['mimetype', 'application/octet-stream'],
        ],
  );
  const response = await fetch(backup ? '/cgi-bin/cgi-backup' : '/cgi-bin/cgi-download', {
    method: 'POST',
    body: new URLSearchParams(form),
  });
  if (!response.ok) throw new UbusError(10, 'HTTP ' + response.status);
  return response.blob();
}
