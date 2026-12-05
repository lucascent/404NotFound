import { tr, msg } from '../../i18n/language.js';
import { useState } from 'react';
import { dockerCommand, dockerList, dockerMutation, validMount, validName, validPublish, validReference } from '../../lib/docker.js';
import { Button, FormRow, Input, Select } from '../../ui/Fields.jsx';
import { Dialog, useFeedback } from '../../ui/Feedback.jsx';
import { Resource, useAction, useResource } from '../PageTools.jsx';

const nameHint = '以字母或数字开头，可使用点、短横线和下划线。';

export function NameDialog({ kind, onClose, onSaved }) {
  const [value, setValue] = useState('');
  const action = useAction();
  const pull = kind === 'pull';
  const label = pull ? tr('镜像地址') : kind === 'create-network' ? tr('网络名称') : tr('数据卷名称');
  const title = pull ? tr('拉取镜像') : kind === 'create-network' ? tr('创建桥接网络') : tr('创建数据卷');
  const input = value.trim(), valid = pull ? validReference(input) : validName(input);
  const submit = (e) => {
    e.preventDefault();
    if (valid) action.run(async () => {
      await dockerCommand(kind, input);
      onSaved();
      onClose();
    }, pull ? msg('已提交拉取任务') : msg('已创建'));
  };
  return <Dialog title={title} onClose={action.busy ? undefined : onClose} dirty={Boolean(value)}
    footer={<Button type="submit" form="docker-name-form" variant="primary" busy={action.busy} disabled={!valid}>{title}</Button>}>
    <form id="docker-name-form" onSubmit={submit}>
      <FormRow label={label} hint={pull ? tr('可填写仓库地址、标签或镜像摘要。') : tr(nameHint)}
        error={input && !valid ? tr('请检查格式。') : undefined}>
        <Input value={value} onChange={setValue} disabled={action.busy} mono maxLength={pull ? 512 : 255}
          placeholder={pull ? 'nginx:alpine' : undefined} />
      </FormRow>
    </form>
  </Dialog>;
}

export function ContainerDialog({ image, reference, onClose, onCreated }) {
  const [name, setName] = useState(''), [network, setNetwork] = useState('-');
  const [volume, setVolume] = useState('-'), [mount, setMount] = useState(''), [publish, setPublish] = useState('');
  const { toast, confirm } = useFeedback();
  const action = useAction();
  const choices = useResource('docker/create-options', async () => {
    const [networks, volumes] = await Promise.all([dockerList('networks'), dockerList('volumes')]);
    return { networks: networks.filter((n) => n.driver === 'bridge' && n.scope === 'local'), volumes };
  });
  const valid = validName(name) && (volume === '-' || validMount(mount)) && (!publish || validPublish(publish));
  const submit = (e) => {
    e.preventDefault();
    if (!valid || !choices.data || choices.error) return;
    action.run(async () => {
      await dockerMutation('create', [name, image, network, volume, volume === '-' ? '-' : mount, publish || '-'], confirm);
      toast(msg('已创建容器 {0}', name));
      onCreated();
    });
  };
  return <Dialog title={tr('创建容器')} onClose={action.busy ? undefined : onClose}
    dirty={Boolean(name || network !== '-' || volume !== '-' || publish)}
    footer={<Button type="submit" form="docker-create-form" variant="primary" busy={action.busy}
      disabled={!valid || !choices.data || Boolean(choices.error)}>{tr('创建容器')}</Button>}>
    <Resource resource={choices}>{({ networks, volumes }) =>
      <form id="docker-create-form" onSubmit={submit}>
        <p className="tile__note">{tr('镜像 {0}', reference)}</p>
        <FormRow label={tr('容器名称')} hint={tr(nameHint)} error={name && !validName(name) ? tr('请检查名称。') : undefined}>
          <Input mono value={name} onChange={setName} maxLength={255} disabled={action.busy} />
        </FormRow>
        <FormRow label={tr('网络')}>
          <Select value={network} onChange={setNetwork} disabled={action.busy}
            options={[[ '-', tr('默认桥接网络') ], ...networks.filter((n) => n.name !== 'bridge').map((n) => n.name)]} />
        </FormRow>
        <FormRow label={tr('TCP 端口映射')} hint={tr('可选。填写监听 IPv4 地址、路由器端口和容器端口。')}
          error={publish && !validPublish(publish) ? tr('请填写 IPv4 地址和两个有效端口。') : undefined}>
          <Input mono value={publish} onChange={setPublish} placeholder="192.168.1.1:8080:80" disabled={action.busy} />
        </FormRow>
        <FormRow label={tr('数据卷')}>
          <Select value={volume} onChange={setVolume} disabled={action.busy}
            options={[[ '-', tr('不挂载') ], ...volumes.map((v) => v.name)]} />
        </FormRow>
        {volume !== '-' && <FormRow label={tr('容器内挂载路径')} hint={tr('填写容器内的绝对路径。')}
          error={mount && !validMount(mount) ? tr('请输入有效的绝对路径。') : undefined}>
          <Input mono value={mount} onChange={setMount} placeholder="/data" disabled={action.busy} />
        </FormRow>}
      </form>
    }</Resource>
  </Dialog>;
}

export function ContainerLogs({ container, onClose }) {
  const logs = useResource('docker/logs/' + container.id, () => dockerCommand('logs', container.id));
  return <Dialog title={tr('{0} 的日志', container.name)} wide onClose={onClose}
    footer={<Button busy={logs.busy} onClick={logs.refresh}>{tr('刷新日志')}</Button>}>
    <p className="tile__note">{tr('最近 100 行，最多显示 24 KB。')}</p>
    <Resource resource={logs}>{(text) => text ? <pre className="logview">{text}</pre> : <p>{tr('暂无日志')}</p>}</Resource>
  </Dialog>;
}
