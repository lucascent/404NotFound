import { serviceOperations } from '../src/lib/serviceOperations.js';
import { historyTextPaths } from '../src/lib/historyPaths.js';
import { cp, writeFile, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [build] = process.argv.slice(2);
const root = build
  ? resolve(build, 'package/openwrt-panel')
  : fileURLToPath(new URL('../../firmware/overlay/package/openwrt-panel/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const specs = Object.fromEntries(
  serviceOperations.map(({ id, title, confirm, authLink, artifact, ...op }) => [
    id,
    { ...op, fields: op.fields.map(({ title, labels, initial, empty, ...field }) => field) },
  ]),
);
await stat(join(root, 'Makefile'));
await stat(join(dist, 'index.html'));
await writeFile(join(root, 'files/operations.json'), JSON.stringify(specs, null, 2) + '\n');
await writeFile(join(root, 'files/history-text-paths'), historyTextPaths.join('\n') + '\n');
const tmp = await mkdtemp(join(root, '.stage-')),
  dest = join(root, 'www'),
  old = join(tmp, 'previous');
try {
  await cp(dist, join(tmp, 'www'), { recursive: true });
  let moved = false;
  try {
    await rename(dest, old);
    moved = true;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  try {
    await rename(join(tmp, 'www'), dest);
  } catch (e) {
    if (moved) await rename(old, dest);
    throw e;
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}
console.log('Prepared ' + dest);
