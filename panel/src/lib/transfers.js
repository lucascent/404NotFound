import { tr } from '../i18n/language.js';
function uploadId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
}

export function temporaryUpload(extension) {
  if (!['bin', 'tar.gz', 'apk'].includes(extension)) throw new TypeError(tr('文件类型无效。'));
  return '/tmp/openwrt-panel-' + uploadId() + '.' + extension;
}
export const wifiCredentialPath = () => '/etc/openwrt-panel/wifi/' + uploadId() + '.pem';
