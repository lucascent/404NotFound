import { randomBytes } from 'node:crypto';
import { imageReference, validMount, validName, validPublish, validReference } from '../docker.js';

const id = () => randomBytes(32).toString('hex');
const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
const error = (stderr) => ({ code: 1, stderr, stdout: '' });
const json = (row) => ok(JSON.stringify(row));
const list = (rows) => ok(rows.map((row) => JSON.stringify(row)).join('\n'));
const newImage = (repository, tag, size, digest = 'sha256:' + id()) =>
  ({ id: 'sha256:' + id(), repository, tag, digest, size });

export function createDockerMock({ catalog, services, seconds }) {
  const images = [newImage('nginx', 'alpine', '52.7MB'), newImage('alpine', '3.22', '8.4MB')];
  const networks = [['bridge', 'bridge'], ['host', 'host'], ['none', 'null'], ['apps', 'bridge']]
    .map(([name, driver]) => ({ id: id(), name, driver, scope: 'local' }));
  const volumes = [{ name: 'web-data', driver: 'local', scope: 'local' }];
  const containers = [{
    id: id(), name: 'web', image: imageReference(images[0]), imageId: images[0].id, state: 'running',
    ports: '192.168.1.1:8080->80/tcp', networks: 'apps', volume: 'web-data', logs: ['Web server started'],
  }, {
    id: id(), name: 'maintenance', image: imageReference(images[1]), imageId: images[1].id, state: 'exited',
    ports: '', networks: 'bridge', volume: '', logs: ['Maintenance finished'],
  }];
  let job = { state: 'idle' }, finish = 0;
  const installed = (name) => catalog.some((p) => p.name === name && p.installed);
  function finishPull() {
    if (job.state !== 'running' || seconds() < finish) return;
    if (!installed('docker') || !services.dockerd?.running || job.image.startsWith('missing/')) {
      job.state = 'failed';
      return;
    }
    const [tagged, digest] = job.image.split('@');
    const colon = tagged.lastIndexOf(':'), hasTag = colon > tagged.lastIndexOf('/');
    const repository = hasTag ? tagged.slice(0, colon) : tagged;
    const tag = hasTag ? tagged.slice(colon + 1) : digest ? '<none>' : 'latest';
    if (!images.some((i) => i.repository === repository && i.tag === tag && (!digest || i.digest === digest)))
      images.push(newImage(repository, tag, '12.4MB', digest));
    job.state = 'done';
  }
  function command([op, target, ...params]) {
    finishPull();
    if (op === 'probe') return json({ client: installed('docker'), daemon: installed('dockerd') });
    if (op === 'pull-status') return json(job);
    if (!installed('docker') || !services.dockerd?.running) return error('Cannot connect to the Docker daemon');
    const container = containers.find((c) => c.id === target);
    switch (op) {
      case 'info': return json({
        version: '29.6.1', arch: 'x86_64', driver: 'overlay2', root: '/opt/docker',
        running: containers.filter((c) => c.state === 'running').length, paused: 0,
        stopped: containers.filter((c) => c.state !== 'running').length, images: images.length,
      });
      case 'containers': return list(containers.map(({ imageId, volume, logs, ...c }) => ({ ...c, status: c.state })));
      case 'images': return list(images);
      case 'networks': return list(networks);
      case 'volumes': return list(volumes);
      case 'logs': return container ? ok(container.logs.slice(-100).join('\n')) : error('No such container');
      case 'start': case 'restart': case 'stop':
        if (!container) return error('No such container');
        container.state = op === 'stop' ? 'exited' : 'running';
        container.logs.push(new Date(seconds() * 1000).toISOString() + ' ' + container.state);
        return ok(target);
      case 'remove-container':
        if (!container) return error('No such container');
        if (container.state === 'running') return error('container in use');
        containers.splice(containers.indexOf(container), 1);
        return ok(target);
      case 'create': {
        const [imageId, network, volume, mount, publish] = params, image = images.find((i) => i.id === imageId);
        if (!image) return error('No such image');
        if (!validName(target) || params.length !== 5 || (publish !== '-' && !validPublish(publish))) return error('invalid container');
        if (containers.some((c) => c.name === target)) return error('name already exists');
        if (network !== '-' && !networks.some((n) => n.name === network && n.driver === 'bridge')) return error('invalid network');
        if (volume === '-' ? mount !== '-' : !volumes.some((v) => v.name === volume) || !validMount(mount)) return error('invalid volume mount');
        const row = { id: id(), name: target, image: imageReference(image), imageId, state: 'created',
          ports: publish === '-' ? '' : publish.replace(/:(\d+)$/, '->$1/tcp'), networks: network === '-' ? 'bridge' : network,
          volume: volume === '-' ? '' : volume, logs: [] };
        containers.push(row);
        return ok(row.id);
      }
      case 'pull':
        if (!validReference(target)) return error('invalid image reference');
        if (job.state === 'running') return error('pull-busy');
        job = { state: 'running', image: target }; finish = seconds() + 2;
        return ok();
      case 'remove-image': {
        const i = images.findIndex((r) => imageReference(r) === target);
        if (i < 0) return error('No such image');
        if (containers.some((c) => c.imageId === images[i].id)) return error('image in use');
        images.splice(i, 1);
        return ok(target);
      }
      case 'create-network': case 'create-volume': {
        if (!validName(target)) return error('invalid resource name');
        if (op === 'create-network') {
          if (networks.some((n) => n.name === target)) return error('network already exists');
          networks.push({ id: id(), name: target, driver: 'bridge', scope: 'local' });
        } else if (!volumes.some((v) => v.name === target)) volumes.push({ name: target, driver: 'local', scope: 'local' });
        return ok(target);
      }
      case 'remove-network': {
        const n = networks.find((r) => r.id === target);
        if (!n) return error('No such network');
        if (['host', 'bridge', 'none'].includes(n.name) || containers.some((c) => c.networks === n.name)) return error('network in use');
        networks.splice(networks.indexOf(n), 1);
        return ok(target);
      }
      case 'remove-volume': {
        const i = volumes.findIndex((r) => r.name === target);
        if (i < 0) return error('No such volume');
        if (containers.some((c) => c.volume === target)) return error('volume in use');
        volumes.splice(i, 1);
        return ok(target);
      }
      default: return error('invalid Docker operation');
    }
  }
  return command;
}
