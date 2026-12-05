export const serviceFiles = {
  'luci-app-mosdns': [
    ['mosdns-config','自定义 YAML','/etc/mosdns/config_custom.yaml','yaml',{plugins:[]}],
    ['mosdns-whitelist','强制本地解析','/etc/mosdns/rule/whitelist.txt','lines',''],
    ['mosdns-blocklist','阻止解析','/etc/mosdns/rule/blocklist.txt','lines',''],
    ['mosdns-greylist','强制远程解析','/etc/mosdns/rule/greylist.txt','lines',''],
    ['mosdns-ddnslist','动态 DNS 域名','/etc/mosdns/rule/ddnslist.txt','lines',''],
    ['mosdns-hosts','主机记录','/etc/mosdns/rule/hosts.txt','lines',''],
    ['mosdns-redirect','域名重定向','/etc/mosdns/rule/redirect.txt','lines',''],
    ['mosdns-local-ptr','本地 PTR 规则','/etc/mosdns/rule/local-ptr.txt','lines',''],
    ['mosdns-streaming','流媒体域名','/etc/mosdns/rule/streaming.txt','lines',''],
  ],
  zerotier:[['zt-local','节点本地 JSON 配置','/etc/zerotier.conf','json',{settings:{}}]],
  'sqm-scripts':[['sqm-env','SQM 全局运行设置','/etc/sqm/sqm.conf','script','']],
  mwan3:[['mwan-hook','线路事件脚本','/etc/mwan3.user','script','#!/bin/sh\n']],
  lldpd:[['lldp-extra','端口与通告附加指令','/etc/lldpd.d/90-panel.conf','lines','']],
  frpc: [
    [
      'frpc-native',
      '原生客户端配置',
      '/etc/openwrt-panel/frpc.json',
      'json',
      { serverAddr: '127.0.0.1', serverPort: 7000, proxies: [], visitors: [] },
    ],
  ],
  frps: [['frps-native', '原生服务端配置', '/etc/openwrt-panel/frps.json', 'json', { bindPort: 7000 }]],
  qosify: [['qos-default', '流量分类规则', '/etc/qosify/00-defaults.conf', 'mapping', '']],
  netifyd: [
    ['netify-config', '采集引擎配置', '/etc/netifyd.conf', 'ini', '[netifyd]\n'],
    ['netify-apps', '本地应用签名', '/etc/netify.d/netify-apps.conf', 'lines', ''],
  ],
  banip: [
    ['ban-allow', '放行名单', '/etc/banip/banip.allowlist', 'lines', ''],
    ['ban-block', '封锁名单', '/etc/banip/banip.blocklist', 'lines', ''],
    ['ban-feeds', '自定义订阅源', '/etc/banip/banip.custom.feeds', 'json', {}],
  ],
  suricata: [
    [
      'suri-yaml',
      '引擎配置',
      '/etc/suricata/suricata.yaml',
      'yaml',
      { 'default-rule-path': '/etc/suricata/rules', 'rule-files': ['local.rules'], outputs: [] },
    ],
    ['suri-rules', '本地检测规则', '/etc/suricata/rules/local.rules', 'lines', ''],
    ['suri-class', '告警分类', '/etc/suricata/classification.config', 'lines', ''],
    ['suri-refs', '告警参考来源', '/etc/suricata/reference.config', 'lines', ''],
    ['suri-threshold', '告警阈值与抑制', '/etc/suricata/threshold.config', 'lines', ''],
  ],
  p0f: [['p0f-fp', '被动指纹库', '/etc/p0f/p0f.fp', 'fingerprint', '']],
};
export function filesFor(name, instance = 'internet') {
  if (name === 'ddns-scripts' && /^[A-Za-z0-9_]{1,80}$/.test(instance))
    return [
      ['update', '服务商更新脚本'],
      ['ip', '地址检测脚本'],
    ].map(([kind, title]) => [
      'ddns-' + kind + '~' + instance,
      title,
      '/etc/openwrt-panel/ddns/' + instance + '-' + kind + '.sh',
      'script',
      '#!/bin/sh\n',
    ]);
  if (name !== 'internet-detector') return serviceFiles[name] || [];
  if (!/^[A-Za-z0-9_]{1,80}$/.test(instance)) return [];
  return [
    ['up', '恢复联网脚本'],
    ['down', '断网脚本'],
    ['regular', '定时任务脚本'],
    ['public-ip', '公网地址变化脚本'],
  ].map(([kind, title]) => [
    'detector-' + kind + '~' + instance,
    title,
    '/etc/internet-detector/' + kind + '-script.' + instance,
    'script',
    '#!/bin/sh\n',
  ]);
}
