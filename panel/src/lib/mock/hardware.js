// Hardware the simulator pretends to be, picked with `?hw=` on the page's address. Parts combine
// with "+" (a "+" in a query string arrives as a space, so spaces and commas work too):
//
//   (none)     the ARM dual-band router the simulator has always been: a DSA switch, two cores
//   x86        an N100 box: four 2.5G ports (igc), two 10G SFP+ cages (ixgbe, one empty),
//              NVMe and SATA disks, Docker, no Wi-Fi, a DMI model left as "Default string"
//   wifi       with x86: a PCIe MT7916 card
//   modem      a Quectel RM520N-GL 5G module on `wwan`, with mwan3 (wan first, wwan backup)
//   nohelper   the router's panel predates panel.overview: the object is missing and this
//              sign-in may not call mwan3, network.wireless up/down or read conntrack counts
//
// Each profile gets a router of its own on the dev server (server.js), so switching profile
// means signing in again.

const mib = 1024 ** 2;
const gib = 1024 ** 3;
const T1 = ['10baseT-H', '10baseT-F', '100baseT-H', '100baseT-F', '1000baseT-F'];
const T25 = [...T1, '2500baseT-F'];
const SFP10 = ['1000baseX-F', '10000baseSR-F'];
const PARTS = ['x86', 'wifi', 'modem', 'nohelper'];

export function profileKey(text) {
  const parts = String(text ?? '').toLowerCase().split(/[+\s,]+/).filter((p) => PARTS.includes(p));
  return [...new Set(parts)].sort((a, b) => PARTS.indexOf(a) - PARTS.indexOf(b)).join('+');
}

export function hardwareProfile(text) {
  const key = profileKey(text);
  const parts = new Set(key.split('+').filter(Boolean));
  const x86 = parts.has('x86');
  const hw = {
    key,
    x86,
    wifi: !x86 || parts.has('wifi'),
    modem: parts.has('modem'),
    helper: !parts.has('nohelper'),
  };
  if (!x86) {
    Object.assign(hw, {
      board: { model: 'OpenWrt AX3000', board_name: 'openwrt,ax3000', system: 'ARMv8 Processor rev 4', target: 'mediatek/filogic' },
      arch: 'aarch64',
      cpu: { model: 'ARMv8 Processor rev 4', cores: 2, maxMHz: 1300, minMHz: 1300 },
      memory: 512 * mib,
      swap: { total: 128 * mib, free: 116 * mib },
      conduit: 'eth0',
      ports: [
        { name: 'lan1', link: '1000F', supported: T1, driver: 'mt7530-mdio', bus: 'platform' },
        { name: 'lan2', link: '1000F', supported: T1, driver: 'mt7530-mdio', bus: 'platform' },
        { name: 'lan3', link: null, supported: T1, driver: 'mt7530-mdio', bus: 'platform' },
        { name: 'lan4', link: '100F', supported: T1, driver: 'mt7530-mdio', bus: 'platform' },
        { name: 'wan', link: '1000F', supported: T1, driver: 'mt7530-mdio', bus: 'platform' },
      ],
      boardJson: { network: { lan: { ports: ['lan1', 'lan2', 'lan3', 'lan4'] }, wan: { device: 'wan' } } },
      lanPorts: ['lan1', 'lan2', 'lan3', 'lan4'],
      wanPort: 'wan',
      temps: [
        { id: 'hwmon0/temp1', chip: 'cpu_thermal', label: '', value: 52, crit: 120 },
        { id: 'hwmon1/temp1', chip: 'mt7915_phy0', label: '', value: 58 },
        { id: 'hwmon2/temp1', chip: 'mt7915_phy1', label: '', value: 63 },
      ],
      fans: [],
      disks: [],
      wifiChip: 'MediaTek MT7981',
      conntrackMax: 16384,
      wireguard: false,
    });
  } else {
    Object.assign(hw, {
      board: { model: 'Default string Default string', board_name: 'default-string-default-string', system: 'Intel(R) N100', target: 'x86/64' },
      dmi: { sys_vendor: 'Default string', product_name: 'Default string', board_vendor: 'CWWK', board_name: 'N100-4L2S' },
      arch: 'x86_64',
      cpu: { model: 'Intel(R) N100', cores: 4, maxMHz: 3400, minMHz: 700 },
      memory: 16 * gib,
      swap: null,
      ports: [
        { name: 'eth0', link: '2500F', supported: T25, driver: 'igc', bus: 'pci' },
        { name: 'eth1', link: '1000F', supported: T25, driver: 'igc', bus: 'pci' },
        { name: 'eth2', link: '2500F', supported: T25, driver: 'igc', bus: 'pci' },
        { name: 'eth3', link: null, supported: T25, driver: 'igc', bus: 'pci' },
        { name: 'eth4', link: '10000F', supported: SFP10, driver: 'ixgbe', bus: 'pci' },
        { name: 'eth5', link: null, supported: SFP10, driver: 'ixgbe', bus: 'pci' },
      ],
      // The generic x86 board.json names only the first two ports.
      boardJson: { network: { lan: { device: 'eth0' }, wan: { device: 'eth1' } } },
      lanPorts: ['eth0', 'eth2', 'eth3', 'eth4'],
      wanPort: 'eth1',
      temps: [
        { id: 'hwmon2/temp1', chip: 'coretemp', label: 'Package id 0', value: 47, crit: 105 },
        ...[0, 1, 2, 3].map((i) => ({ id: `hwmon2/temp${i + 2}`, chip: 'coretemp', label: `Core ${i}`, value: 43 + i * 1.5, crit: 105 })),
        { id: 'hwmon1/temp1', chip: 'nvme', label: 'Composite', value: 41.9, crit: 84.85 },
        { id: 'hwmon0/temp1', chip: 'acpitz', label: '', value: 27.8, crit: 105 },
      ],
      fans: [{ id: 'hwmon3/fan1', chip: 'nct6116', label: 'CPU_FAN', rpm: 1450 }],
      disks: [
        { name: 'nvme0n1', model: 'Samsung SSD 980 500GB', tran: 'nvme', size: 500107862016, rota: false, removable: false, temp: 41, health: 'ok',
          mounts: [{ path: '/opt', fs: 'ext4', total: 483183820800, used: 41875931136 }] },
        { name: 'sda', model: 'KINGSTON SA400S37240G', tran: 'sata', size: 240057409536, rota: false, removable: false, temp: 33, health: 'ok',
          mounts: [{ path: '/mnt/sda1', fs: 'ext4', total: 236223201280, used: 151397597184 }] },
      ],
      wifiChip: 'MediaTek MT7916',
      conntrackMax: 262144,
      wireguard: true,
    });
    if (hw.wifi)
      hw.temps.push(
        { id: 'hwmon4/temp1', chip: 'mt7915_phy0', label: '', value: 55 },
        { id: 'hwmon5/temp1', chip: 'mt7915_phy1', label: '', value: 59 },
      );
  }
  if (hw.modem)
    hw.modems = [
      { id: '0', manufacturer: 'Quectel', model: 'RM520N-GL', revision: 'RM520NGLAAR03A03M4G', operator: 'China Mobile',
        tech: ['lte', '5gnr'], state: 'connected', quality: 78, rsrp: -92, rsrq: -11, sinr: 14.5, rssi: -63, port: 'wwan0' },
    ];
  else hw.modems = [];

  // The router's configuration for this hardware (the default ARM router keeps the fixtures').
  hw.config = (c) => {
    if (x86) {
      const bridge = c.network.find((r) => r['.type'] === 'device' && r.name === 'br-lan');
      if (bridge) bridge.ports = [...hw.lanPorts];
      const wan = c.network.find((r) => r['.name'] === 'wan');
      if (wan) wan.device = hw.wanPort;
      if (!hw.wifi) c.wireless = [];
      c.network.push(
        { '.type': 'interface', '.name': 'wg0', '.anonymous': false, proto: 'wireguard', listen_port: '51820', addresses: ['10.8.0.1/24'] },
        ...['Phone', 'Office', 'Laptop'].map((description, i) => ({
          '.type': 'wireguard_wg0', '.name': 'cfg09000' + (i + 1), '.anonymous': true, description,
          allowed_ips: ['10.8.0.' + (i + 2) + '/32'], persistent_keepalive: '25',
        })),
      );
    }
    if (hw.modem) {
      c.network.push({
        '.type': 'interface', '.name': 'wwan', '.anonymous': false, proto: 'modemmanager',
        device: '/sys/devices/pci0000:00/0000:00:1c.4/0000:06:00.0', apn: 'cmnet', iptype: 'ipv4v6', metric: '20',
      });
      // mwan3: wan first, the modem as the backup.
      const mwan3 = c.mwan3 || (c.mwan3 = []);
      const at = mwan3.findIndex((r) => r['.type'] === 'member');
      mwan3.splice(at < 0 ? mwan3.length : at, 0, {
        '.type': 'interface', '.name': 'wwan', '.anonymous': false, enabled: '1', family: 'ipv4',
        track_ip: ['223.5.5.5', '119.29.29.29'], track_method: 'ping', reliability: '1',
      });
      mwan3.push(
        { '.type': 'member', '.name': 'wwan_m2_w1', '.anonymous': false, interface: 'wwan', metric: '2', weight: '1' },
        { '.type': 'policy', '.name': 'wan_wwan', '.anonymous': false, use_member: ['wan_m1_w1', 'wwan_m2_w1'], last_resort: 'unreachable' },
      );
    }
  };
  return hw;
}
