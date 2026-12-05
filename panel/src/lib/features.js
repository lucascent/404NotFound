import { createContext, useContext } from 'react';
import { callMany, unwrap } from './ubus.js';
import { dockerHelper } from './docker.js';
const paths = {
  arpScan: '/usr/bin/arp-scan',
  block: '/sbin/block',
  nft: '/usr/sbin/nft',
  ipFull: '/usr/libexec/ip-full',
  ipTiny: '/usr/libexec/ip-tiny',
  swconfig: '/sbin/swconfig',
  dropbear: '/usr/sbin/dropbear',
  uhttpd: '/usr/sbin/uhttpd',
  odhcpd: '/usr/sbin/odhcpd',
  dnsmasq: '/usr/sbin/dnsmasq',
  apk: '/usr/bin/apk',
  zram: '/sys/class/zram-control',
};
export async function detectFeatures() {
  const result = await callMany([
    ['uci', 'get', { config: 'wireless' }],
    ['uci', 'get', { config: 'network' }],
    ['file', 'list', { path: '/sys/class/leds' }],
    ['rc', 'list', { name: 'sysntpd' }],
    ['file', 'exec', { command: dockerHelper, params: ['probe'] }],
    ...Object.values(paths).map((path) => ['file', 'stat', { path }]),
    ['file', 'exec', { command: '/usr/sbin/dnsmasq', params: ['--version'] }],
  ]);
  // A missing optional package is normal. A broken transport must remain retryable.
  const [wifi, network, leds, services, docker, ...stats] = result;
  unwrap(network);
  const hasType = (reply, type) => Object.values(reply?.values || {}).some((s) => s['.type'] === type);
  const flags = Object.fromEntries(Object.keys(paths).map((key, i) => [key, Boolean(stats[i]?.type)]));
  const ntp = services.sysntpd;
  let dockerInstalled = false;
  if (docker.code === 0) {
    try {
      const { client, daemon } = JSON.parse(docker.stdout);
      dockerInstalled = client === true || daemon === true;
    } catch { /* Optional helper unavailable on this device. */ }
  }
  const dnsOptions = (result.at(-1)?.stdout?.match(/compile time options:\s*([^\n]+)/i)?.[1] || '')
    .toLowerCase()
    .split(/\s+/);
  return {
    ...flags,
    docker: dockerInstalled,
    dnssec: flags.dnsmasq && dnsOptions.includes('dnssec'),
    dhcp: flags.odhcpd || flags.dnsmasq,
    wifi: hasType(wifi, 'wifi-device'),
    leds: Boolean(leds.entries?.length),
    swconfig: flags.swconfig && hasType(network, 'switch'),
    sysntpd: Boolean(ntp),
    ntpEnabled: Boolean(Number(ntp?.enabled)),
  };
}
export const FeaturesContext = createContext({});
export const useFeatures = () => useContext(FeaturesContext);
