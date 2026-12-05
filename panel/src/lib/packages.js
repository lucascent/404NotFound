import { download, execOk } from './fs.js';

export const apkHelper = '/usr/libexec/openwrt-panel-apk';

export async function packageCatalog(view) {
  await execOk(apkHelper, ['catalog', view]);
  const blob = await download('/tmp/openwrt-panel-' + view + '.json', view + '.json');
  const data = JSON.parse(await blob.text());
  return Array.isArray(data) ? data : data.packages || [];
}
