// A little-endian Ethernet PCAP containing a single documentation-address UDP datagram.
export function sampleCapture() {
  const frame = Buffer.from(
    '020000000002020000000001080045000020000000004011f6c9c0000201c0000202cf080035000c000074657374',
    'hex',
  );
  const packet = Buffer.alloc(40 + frame.length);
  packet.writeUInt32LE(0xa1b2c3d4);
  packet.writeUInt16LE(2, 4);
  packet.writeUInt16LE(4, 6);
  packet.writeUInt32LE(65535, 16);
  packet.writeUInt32LE(1, 20);
  packet.writeUInt32LE(Math.floor(Date.now() / 1000), 24);
  packet.writeUInt32LE(frame.length, 32);
  packet.writeUInt32LE(frame.length, 36);
  frame.copy(packet, 40);
  return packet;
}

export function networkOperations(configs, services, blobs) {
  const networks = new Map(
    configs.zerotier
      .filter((r) => r.id)
      .map((r) => [
        r.id,
        { id: r.id, name: r['.name'], status: 'OK', allowManaged: r.allow_managed === '1' },
      ]),
  );
  const moons = new Map(),
    stoppedQueues = new Set(),
    offline = new Set();
  const json = (value) => JSON.stringify(value, null, 2);
  const activeQueues = () =>
    configs.sqm.filter((r) => r.enabled === '1' && !stoppedQueues.has(r.interface)).map((r) => r.interface);
  return (id, v) => {
    switch (id) {
      case 'zt-status':
        return json({
          address: '0123456789',
          online: Boolean(services.zerotier?.running),
          version: '1.16.2',
        });
      case 'zt-networks':
        return json([...networks.values()]);
      case 'zt-peers':
        return json([
          { address: '9876543210', role: 'LEAF', paths: [{ address: '192.0.2.2/9993', active: true }] },
        ]);
      case 'zt-join':
        networks.set(v.network, { id: v.network, status: 'REQUESTING_CONFIGURATION' });
        return '200 join OK';
      case 'zt-leave':
        networks.delete(v.network);
        return '200 leave OK';
      case 'zt-get':
      case 'zt-set': {
        const row = networks.get(v.network);
        if (!row) throw Error('404 network not found');
        if (id === 'zt-get') return String(row[v.property] ?? '');
        const [key, val] = v.setting.split('=');
        row[key] = val === '1';
        return '200 set OK';
      }
      case 'zt-moons':
        return json([...moons.values()]);
      case 'zt-orbit':
        moons.set(v.moon, { id: v.moon, seed: v.seed });
        return '200 orbit OK';
      case 'zt-deorbit':
        moons.delete(v.moon);
        return '200 deorbit OK';
      case 'zt-bonds':
        return '[]';
      case 'sqm-queues':
        return services.sqm?.running ? activeQueues().join('\n') : '';
      case 'sqm-start':
        stoppedQueues.delete(v.interface);
        return v.interface;
      case 'sqm-stop':
        stoppedQueues.add(v.interface);
        return v.interface;
      case 'sqm-stats':
        return activeQueues().includes(v.interface)
          ? 'qdisc cake 8001: root\n Sent 4096 bytes 32 pkt (dropped 0)'
          : 'qdisc noqueue 0: root';
      case 'mwan-ifup':
        offline.delete(v.interface);
        return v.interface;
      case 'mwan-ifdown':
        offline.add(v.interface);
        return v.interface;
      case 'mwan-status':
      case 'mwan-interfaces':
        return configs.mwan3
          .filter((r) => r['.type'] === 'interface')
          .map((r) => r['.name'] + (r.enabled === '1' && !offline.has(r['.name']) ? ' online' : ' offline'))
          .join('\n');
      case 'mwan-policies':
      case 'mwan-rules':
        return json(configs.mwan3.filter((r) => r['.type'] === (id === 'mwan-rules' ? 'rule' : 'policy')));
      case 'lldp-neighbors':
        return 'Interface: br-lan\n  ChassisID: 02:00:00:00:00:02\n  SysName: lab-switch\n  PortID: Ethernet1';
      case 'lldp-interfaces':
        return json(configs.lldpd[0].interface || ['br-lan']);
      case 'lldp-config':
        return json(configs.lldpd[0]);
      case 'tcp-devices':
        return '1.br-lan\n2.wan\n3.lo\n4.any';
      case 'tcp-capture':
        return '192.0.2.1.53000 > 192.0.2.2.53: UDP, length 4\n1 packet captured';
      case 'tcp-read':
      case 'tcp-last': {
        const packet = blobs.get(
          id === 'tcp-last'
            ? '/tmp/openwrt-panel-jobs/tcp-capture/output/capture.pcap'
            : '/tmp/openwrt-panel-input/tcpdump/' + v.capture,
        );
        if (!packet) throw Error('PCAP file not found');
        if (
          packet.length < 24 ||
          !['d4c3b2a1', 'a1b2c3d4', '4d3cb2a1', 'a1b23c4d', '0a0d0d0a'].includes(
            packet.subarray(0, 4).toString('hex'),
          )
        )
          throw Error('Invalid PCAP');
        return 'PCAP · ' + packet.length + ' bytes (simulated reader)';
      }
      default:
        return null;
    }
  };
}
