import { tr, msg, MessageError } from '../../i18n/language.js';
import { useState } from 'react';
import { call } from '../../lib/ubus.js';
import { trackedWrite } from '../../lib/historyActivity.js';
import { list, readFile, removeFile, writeFile } from '../../lib/fs.js';
import { useUciForm } from '../../lib/useUciForm.js';
import { managementEndpoint, listener } from '../../lib/validate.js';
import { fields } from '../../lib/formSchema.js';
import {
  Badge,
  Button,
  FormRow,
  Loading,
  Password,
  ReadError,
  TextArea,
  Toolbar,
} from '../../ui/Fields.jsx';
import { useFeedback } from '../../ui/Feedback.jsx';
import { Tile } from '../../ui/Tile.jsx';
import { SaveBar } from '../../ui/SaveBar.jsx';
import { SectionTable, saveRow } from '../ConfigEditor.jsx';
import { Refresh, Resource, useAction, useResource } from '../PageTools.jsx';
import { Single, optionsFrom, validateGroups } from '../network/Settings.jsx';
import { readOptional, UploadField } from './Files.jsx';

function PasswordPage({ page }) {
  const [a, setA] = useState(''),
    [b, setB] = useState(''),
    [attempt, setAttempt] = useState(false);
  const act = useAction();
  const strength = !a
    ? 0
    : a.length < 6
      ? 1
      : a.length >= 8 && /[A-Z]/.test(a) && /[a-z]/.test(a) && /\d/.test(a) && /\W/.test(a)
        ? 4
        : a.length >= 7 && [/[A-Z]/, /[a-z]/, /\d/].filter((re) => re.test(a)).length >= 2
          ? 3
          : 2;
  const write = () => {
    setAttempt(true);
    if (!a || a !== b) return;
    act.run(async () => {
      await trackedWrite(null, () => call('rpc-sys', 'password_set', { user: 'root', password: a }), { password: true });
      setA('');
      setB('');
      setAttempt(false);
    }, msg('管理密码已修改'));
  };
  return (
    <Tile icon={page.icon} title={tr('路由器密码')}>
      <FormRow label={tr('新密码')} error={attempt && !a && tr('请输入新密码。')}>
        <Password autoComplete="new-password" value={a} onChange={setA} />
      </FormRow>
      <FormRow label={tr('确认密码')} error={attempt && a !== b && tr('两次输入的密码不同。')}>
        <Password autoComplete="new-password" value={b} onChange={setB} />
      </FormRow>
      <div className="strength" aria-label={tr('密码强度 {0}/4', strength)}>
        {[1, 2, 3, 4].map((i) => (
          <i key={i} data-on={i <= strength ? '' : undefined} />
        ))}
      </div>
      <Button variant="primary" busy={act.busy} onClick={write}>
        {tr('修改密码')}
      </Button>
    </Tile>
  );
}
const authorized = '/etc/dropbear/authorized_keys',
  keyDir = '/etc/apk/keys/';
const keyPattern =
  /^((?:(?:^|,)[^ =,]+(?:=(?:[^ ",]+|"(?:[^"\\]|\\.)*"))?)+ +)?(ssh-dss|ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|sk-ecdsa-sha2-nistp256@openssh\.com|sk-ssh-ed25519@openssh\.com)\s+([A-Za-z0-9+/]+=*)(?:\s+(.*))?$/;
async function decodeKey(line) {
  const m = keyPattern.exec(line.trim());
  if (!m) return null;
  try {
    const bytes = Uint8Array.from(atob(m[3]), (s) => s.charCodeAt(0)),
      view = new DataView(bytes.buffer);
    let pos = 0;
    const take = () => {
      const n = view.getUint32(pos);
      pos += 4;
      if (n < 1 || pos + n > bytes.length) throw new Error();
      const v = bytes.slice(pos, pos + n);
      pos += n;
      return v;
    };
    const string = (v) => new TextDecoder().decode(v);
    if (string(take()) !== m[2]) return null;
    let bits;
    if (m[2] === 'ssh-rsa' || m[2] === 'ssh-dss') {
      const first = take(),
        part = m[2] === 'ssh-rsa' ? take() : first;
      const n = part.findIndex((b) => b !== 0);
      if (n < 0) return null;
      bits = (part.length - n - 1) * 8 + 32 - Math.clz32(part[n]);
      if (m[2] === 'ssh-dss') {
        take();
        take();
        take();
      }
    } else if (m[2].includes('ed25519')) {
      if (take().length !== 32) return null;
      bits = 256;
    } else {
      const curve = string(take());
      if (!/^nistp(256|384|521)$/.test(curve) || !m[2].includes(curve)) return null;
      bits = Number(curve.slice(5));
      take();
    }
    if (m[2].startsWith('sk-')) take();
    if (pos !== bytes.length) return null;
    const hash = await fingerprint(bytes);
    return { type: m[2], bits, comment: m[4] || '', hash, body: m[3], line };
  } catch {
    return null;
  }
}
async function fingerprint(bytes) {
  // Router logins may use HTTP on the LAN, where Web Crypto is not available.
  const { sha256 } = await import('@noble/hashes/sha256');
  const result = globalThis.crypto?.subtle
    ? new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    : sha256(bytes);
  return 'SHA256:' + btoa(String.fromCharCode(...result)).replace(/=+$/, '');
}
function Keys({ page, apk }) {
  const res = useResource(apk ? 'apk-keys' : 'ssh-keys', async () => {
    if (apk) {
      const names = (await list('/etc/apk/keys')).filter(
        (e) => e.type === 'file' && /^[\w.+-]+$/.test(e.name),
      );
      return {
        keys: await Promise.all(
          names.map(async (f) => ({ file: f.name, line: await readFile(keyDir + f.name) })),
        ),
      };
    }
    const raw = await readOptional(authorized);
    return {
      raw,
      keys: await Promise.all(
        raw
          .split('\n')
          .filter((l) => l.trim() && !l.startsWith('#'))
          .map(async (line, i) => ({ ...(await decodeKey(line)), line, id: i })),
      ),
    };
  });
  const [input, setInput] = useState(''),
    action = useAction(),
    { confirm } = useFeedback();
  const add = (contents, name) =>
    action.run(async () => {
      if (apk) {
        const content = contents.trim();
        if (
          !/^-----BEGIN (?:RSA )?PUBLIC KEY-----[\r\n]+[A-Za-z0-9+/=\s]+-----END (?:RSA )?PUBLIC KEY-----$/.test(
            content,
          )
        )
          throw new MessageError('请选择 PEM 格式的软件源公钥。');
        const file = (name || 'key_' + Date.now() + '.pem').replace(/[^a-zA-Z0-9_.-]/g, '_');
        if (
          !file.endsWith('.pem') ||
          file.startsWith('.') ||
          res.data.keys.some((k) => k.file === file || k.line.trim() === content)
        )
          throw new MessageError('文件名无效或公钥已存在。');
        if ((await list('/etc/apk/keys')).some((e) => e.name === file)) throw new MessageError('同名文件已存在。');
        await writeFile(keyDir + file, content + '\n', 384);
      } else {
        const keys = await Promise.all(contents.trim().split(/\r?\n/).map(decodeKey));
        if (!keys.length || keys.some((k) => !k)) throw new MessageError('请输入有效的 OpenSSH 公钥。');
        const raw = await readOptional(authorized);
        if (raw !== res.data.raw) throw new MessageError('密钥文件已更改，请刷新。');
        if (
          keys.some((k) => res.data.keys.some((x) => x.body === k.body)) ||
          new Set(keys.map((k) => k.body)).size !== keys.length
        )
          throw new MessageError('此公钥已存在。');
        await writeFile(
          authorized,
          [raw.trimEnd(), ...keys.map((k) => k.line.trim())].filter(Boolean).join('\n') + '\n',
          384,
        );
      }
      setInput('');
      res.refresh();
    }, msg('公钥已添加'));
  const del = (k) =>
    action.run(async () => {
      if (
        !(await confirm({
          title: msg('删除公钥？'),
          body: k.file || k.comment || k.hash || msg('所选公钥将失去访问权限。'),
          action: msg('删除'),
          danger: true,
        }))
      )
        return;
      if (apk) await removeFile(keyDir + k.file);
      else {
        const raw = await readOptional(authorized);
        if (raw !== res.data.raw) throw new MessageError('密钥文件已更改，请刷新。');
        await writeFile(
          authorized,
          raw
            .split('\n')
            .filter((l) => l !== k.line)
            .join('\n'),
          384,
        );
      }
      res.refresh();
    });
  return (
    <Tile icon={page.icon} title={apk ? tr('软件源公钥') : tr('SSH 公钥')} side={<Refresh resource={res} />}>
      <Resource resource={res}>
        {({ keys }) => (
          <>
            <div className="cards">
              {keys.map((k, i) => (
                <div className="card" key={k.file || i}>
                  <b>{k.file || k.comment || tr('SSH 公钥')}</b>
                  <p>
                    {k.type && (
                      <Badge>
                        {tr('{0} · {1} 位', k.type, k.bits)}
                      </Badge>
                    )}
                  </p>
                  <p className="mono wrap">{k.hash || k.line}</p>
                  <Button
                    variant="danger"
                    disabled={action.busy || (apk && /^openwrt-(snapshots|\d+\.\d+)/i.test(k.file))}
                    onClick={() => del(k)}
                  >
                    {tr('删除')}
                  </Button>
                </div>
              ))}
            </div>
            {!keys.length && <p className="tile__foot">{tr('尚未添加公钥')}</p>}
            <FormRow label={tr('粘贴公钥')}>
              <TextArea value={input} onChange={setInput} />
            </FormRow>
            <Toolbar>
              <Button disabled={!input.trim() || action.busy} onClick={() => add(input)}>
                {tr('添加')}
              </Button>
              <UploadField
                label={tr('导入公钥文件')}
                disabled={action.busy}
                onFile={async (f) => add(await f.text(), f.name)}
              />
            </Toolbar>
          </>
        )}
      </Resource>
    </Tile>
  );
}
function Access({ page, http }) {
  const config = http ? 'uhttpd' : 'dropbear',
    form = useUciForm([config, 'network'], {
      page: 'admin-' + config,
      validate: (draft, base) => {
        const errs = validateGroups([[config, config, fields(config + '.' + config)]])(draft, base);
        if (http)
          for (const s of draft.uhttpd) {
            const existing = base?.uhttpd?.find((v) => v['.name'] === s['.name']);
            if (
              !['listen_http', 'listen_https', 'redirect_https'].some(
                (k) => JSON.stringify(s[k]) !== JSON.stringify(existing?.[k]),
              )
            )
              continue;
            for (const k of ['listen_http', 'listen_https'])
              if ([].concat(s[k] || []).some((v) => !listener(v)))
                errs['uhttpd/' + s['.name'] + '/' + k] =
                  tr('填写 IP 和 1–65535 的端口，IPv6 地址用方括号包住。');
            if (!managementEndpoint(s, location.origin) && !Object.keys(errs).length)
              errs[
                'uhttpd/' + s['.name'] + '/' + (s.redirect_https === '1' ? 'listen_https' : 'listen_http')
              ] = tr('请保留有效的管理监听地址。');
          }
        return errs;
      },
    });
  if (form.error || !form.draft)
    return (
      <Tile icon={page.icon} title={page.title}>
        {form.error ? <ReadError error={form.error} retry={form.reload} /> : <Loading />}
      </Tile>
    );
  const defs = fields(config + '.' + config),
    row = form.sections(config, config)[0];
  let destination = '';
  if (
    http &&
    row &&
    ['listen_http', 'listen_https', 'redirect_https'].some((k) => form.changed(config, row['.name'], k))
  ) {
    destination = managementEndpoint(row, location.origin);
  }
  return (
    <>
      {http ? (
        <Single
          form={form}
          config={config}
          type={config}
          title={tr('HTTP(S) 访问')}
          icon={page.icon}
          defs={defs}
        />
      ) : (
        <SectionTable
          form={form}
          config={config}
          type={config}
          title={tr('SSH 访问实例')}
          icon={page.icon}
          defs={defs}
          options={optionsFrom(form)}
          cols={[
            ['Port', tr('端口'), { render: (r) => r.Port || 22 }],
            ['Interface', tr('接口'), { render: (r) => r.DirectInterface || r.Interface || tr('全部') }],
            ['PasswordAuth', tr('密码认证')],
            ['RootPasswordAuth', tr('root 密码登录')],
          ]}
          defaults={{ Port: '22', enable: '1', PasswordAuth: 'on', RootPasswordAuth: 'on' }}
          prepare={(r) => ({ ...r, _direct: r.DirectInterface ? '1' : '0' })}
          commit={(before, row) => {
            const r = { ...row };
            delete r[r._direct === '1' ? 'Interface' : 'DirectInterface'];
            delete r._direct;
            saveRow(form, config, config, before, r);
          }}
        />
      )}
      <SaveBar form={form} newAddress={destination} />
    </>
  );
}
export default function Admin({ page, tab }) {
  return (
    <div className="bento">
      {tab === 'password' ? (
        <PasswordPage page={page} />
      ) : ['keys', 'repositories'].includes(tab) ? (
        <Keys key={tab} page={page} apk={tab === 'repositories'} />
      ) : (
        <Access key={tab} page={page} http={tab === 'http'} />
      )}
    </div>
  );
}
