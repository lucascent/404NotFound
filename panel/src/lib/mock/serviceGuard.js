import { createHash, randomBytes } from 'node:crypto';
import { guardedOperations, guardedServices } from '../serviceGuard.js';

const pages = { samba4: 'samba', uhttpd: 'admin/http', dnsmasq: 'dns', miniupnpd: 'upnp', dockerd: 'docker', firewall: 'firewall' };
const page = name => pages[name] || name;
const span = (ip, port) => `${ip}:${port}/tcp`;
const flag = value => ['1','true','on','yes'].includes(String(value));
const configFor = service => service === 'miniupnpd' ? 'upnpd' : service;
const bound = (a, b) => a === b || a === '0.0.0.0' || b === '0.0.0.0';
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const requestDigest = (request, plan) => digest([request.service === 'uci'
  ? { ...request, configs: [...(request.configs || [])].sort() } : request, plan]);
const taskJobs = { tcpdump: ['tcp-capture'], iperf3: ['iperf-server','iperf-client'], flent: ['flent-run','flent-batch'],
  p0f: ['p0f-capture','p0f-live','p0f-read'], suricata: ['suri-nfq','suri-afpacket','suri-live','suri-pcap'], wakeonlan: [] };
const issue = (level, code, owner, resource, ownerPage = page(owner)) => ({ level, code, owner, resource, page: ownerPage });
const queues = (name, config) => (config[name] || []).filter(row => name === 'sqm' ? flag(row.enabled) :
  ['interface', 'device'].includes(row['.type']) && !flag(row.disabled)).map(row => row.interface || row.name || row['.name']);

function accelerationFeatures(config) {
  const fw = config.firewall?.find(row => row['.type'] === 'defaults') || {};
  const engine = config.turboacc?.find(row => row['.name'] === 'config')?.fastpath;
  return [Number(fw.flow_offloading) > 0 && 'flow_offloading',
    (Number(fw.fullcone) > 0 || flag(fw.fullcone6)) && 'fullcone',
    ['reno','bbr'].includes(fw.tcpcca) && fw.tcpcca,
    engine && engine !== 'disabled' && engine].filter(Boolean);
}

function configured(name, config) {
  if (name === 'turboacc') return accelerationFeatures(config).length > 0;
  const rows = config[configFor(name)] || [], first = rows[0] || {};
  if (name === 'sqm' || name === 'qosify') return queues(name, config).length > 0;
  if (name === 'openclash') return flag(first.enable);
  if (name === 'homeproxy') return Boolean(first.main_node && first.main_node !== 'nil' ||
    rows.some(row => ['server','server_node'].includes(row['.type']) && flag(row.enabled)));
  if (name === 'mosdns' || name === 'miniupnpd') return flag(first.enabled);
  if (name === 'wireguard') return (config.network || []).some(row => row.proto === 'wireguard');
  return rows.length ? true : null;
}

export function createGuardMock({ configs, services, device, history, native, now }) {
  const tokens = new Map();
  const switchResults = new Map();
  function status(name) {
    const unit = services[name];
    const has = configured(name, configs);
    const task = Object.hasOwn(taskJobs,name), wg = name === 'wireguard';
    const kind = task ? 'task' : wg ? 'interface' : name === 'sqm' ? 'queue' : name === 'turboacc' ? 'kernel' : 'service';
    let active = unit?.running ? ['main'] : [];
    if (wg) active = configs.network.filter(row => row.proto === 'wireguard' && device.online(row['.name'])).map(row => row['.name']);
    if (task) active = taskJobs[name].filter(id =>
      device.command('/usr/libexec/openwrt-panel-ops',['status',id]).stdout?.startsWith('running\n'));
    if (kind === 'queue') active = unit?.running ? queues(name, configs) : [];
    if (kind === 'kernel') active = unit?.running ? accelerationFeatures(configs) : [];
    const names = wg ? ['wireguard-tools'] : [name,{iperf3:'iperf3-ssl',tcpdump:'tcpdump-mini'}[name]];
    return { managed: guardedServices.has(name) || task || wg, kind, installed: Boolean(unit || name === 'p0f' || device.installed(names)),
      wanted: kind === 'kernel' ? Boolean(unit?.running) : null,
      enabled: !unit || task || wg ? null : Boolean(unit.enabled), running: active.length > 0, configured: has, active };
  }
  function serviceIssues(name, action, cfg, saving = false) {
    if (['stop','disable'].includes(action)) return [];
    const issues = [], boot = action === 'enable', state = boot ? 'enabled' : 'running';
    if (saving && !services[name]?.[state]) return issues;
    if (!saving && configured(name, cfg) === false) issues.push(issue('block','not_configured',name,name));
    const peers = { ksmbd: 'samba4', samba4: 'ksmbd', openclash: 'homeproxy', homeproxy: 'openclash' };
    const peer = peers[name];
    if (peer && services[peer]?.[state] && configured(peer, cfg) !== false) {
      const smb = name === 'samba4' || name === 'ksmbd';
      issues.push(issue(!saving && smb ? 'switch' : 'block', smb ? 'smb_port' : 'proxy_scope', peer, smb ? 'TCP 445' : 'LAN'));
    }
    if (name === 'sqm' || name === 'qosify') {
      const other = name === 'sqm' ? 'qosify' : 'sqm';
      for (const net of queues(name, cfg)) if (services[other]?.[state] && queues(other, cfg).includes(net))
        issues.push(issue('block', 'qdisc', other, net));
      if (queues(name, cfg).length && cfg.firewall?.some(row => flag(row.flow_offloading_hw)))
        issues.push(issue('warn','offload','turboacc',queues(name, cfg).join(', ')));
    }
    if (name === 'mosdns' || name === 'https-dns-proxy') {
      const other = name === 'mosdns' ? 'https-dns-proxy' : 'mosdns';
      const mos = cfg.mosdns?.[0] || {}, doh = cfg['https-dns-proxy']?.[0] || {};
      if (services[other]?.[state] && flag(mos.redirect) && doh.dnsmasq_config_update !== '-')
        issues.push(issue('block','dns_owner',other,'dnsmasq'));
    }
    return issues;
  }
  function assessments(request, ctx) {
    const {service, action} = request;
    if (service === 'wireguard') {
      const tunnel = configs.network.find(row => row['.name'] === request.id && row.proto === 'wireguard');
      if (!tunnel || !['up','down'].includes(action)) return {error:'invalid'};
      const issues = [], port = tunnel.listen_port;
      if (action === 'up' && port) for (const other of configs.network) {
        if (other !== tunnel && other.proto === 'wireguard' && other.listen_port === port && device.online(other['.name']))
          issues.push(issue('block','listen_port',other['.name'],`*:${port}/udp`,'wireguard'));
      }
      return {managed:true,issues,state:[tunnel,device.online(tunnel['.name'])]};
    }
    if (service === 'frp') return ['frpc','frps'].includes(request.id) && ['native','uci'].includes(action)
      ? {managed:true,issues:services[request.id]?.running ? [issue('warn','unknown_config',request.id,'FRP', 'frp/'+request.id)] : []}
      : {error:'invalid'};
    if (service === 'uci' || service === 'history') {
      if (service === 'history' && !history().canPreview(request.id)) return { error:'missing' };
      let overlay;
      try { overlay = service === 'uci' ? ctx.s.staged : history().candidate(request.id, request.path); }
      catch { return {error:'invalid'}; }
      const cfg = { ...configs, ...overlay };
      const names = Object.keys(overlay), issues = [];
      for (const key of names) {
        const name = key === 'upnpd' ? 'miniupnpd' : key;
        if (!guardedServices.has(name)) continue;
        const before = serviceIssues(name, 'restart', configs, true);
        for (const entry of serviceIssues(name, 'restart', cfg, true))
          if (!before.some(old => digest(old) === digest(entry))) issues.push(entry);
        if (key === 'firewall' && (cfg.firewall || []).some(row => flag(row.flow_offloading_hw))
          && !configs.firewall.some(row => flag(row.flow_offloading_hw)) && services.sqm?.running)
          issues.push(issue('warn','offload','sqm',queues('sqm', cfg).join(', ')));
      }
      return { managed: true, issues, state: digest(overlay) };
    }
    if (service === 'docker' || service === 'operation') {
      if (service === 'operation' && !guardedOperations.has(request.id)) return { managed:false };
      const issues = [];
      let bind;
      const containers = (device.command('/usr/libexec/openwrt-panel-docker', ['containers']).stdout || '').trim()
        .split('\n').filter(Boolean).map(line => JSON.parse(line));
      if (service === 'docker') {
        const mapping = action === 'create' ? request.args?.[5] : containers.find(c=>c.id === request.args?.[0])?.ports;
        const m = String(mapping || '').match(/^([\d.]+):(\d+)(?::|->)/);
        if (m) bind = [m[1],Number(m[2])];
      } else if (request.id === 'iperf-server' || request.id === 'lucky-port') {
        bind = [request.values?.bind || '0.0.0.0',Number(request.values?.port || 5201)];
      } else if (request.id === 'sqm-start' || request.id.startsWith('qos-')) {
        issues.push(...serviceIssues(request.id === 'sqm-start' ? 'sqm' : 'qosify', 'start', configs, true));
      }
      if (bind) {
        const [host, port] = bind;
        const level = action === 'create' ? 'warn' : 'block';
        const listeners = [
          ['uhttpd', 80],['uhttpd', 443],['dnsmasq',53],['dropbear',22],['samba4',445],['ksmbd',445],
        ];
        for (const [name, used] of listeners) if (services[name]?.running && port === used)
          issues.push(issue(level, 'listen_port', name, span(host, port)));
        for (const c of containers) {
          if (c.state !== 'running' || c.id === request.args?.[0]) continue;
          const m = c.ports?.match(/^([\d.]+):(\d+)->/);
          if (m && bound(m[1],host) && Number(m[2]) === port) issues.push(issue(level,'listen_port',c.name,span(host,port),'docker-containers'));
        }
      }
      return { managed:true, issues };
    }
    if (!guardedServices.has(service)) return { managed:false };
    if (!services[service] || !['enable','disable','start','restart','stop'].includes(action)) return {error:'invalid'};
    return { managed:true, issues:serviceIssues(service, action, configs), state:status(service) };
  }
  function checked({request,token,choice}, ctx) {
    const plan = assessments(request,ctx), record = tokens.get(token);
    if (!plan.managed) return plan.error ? plan : {error:'invalid'};
    if (!record || record.sid !== ctx.sid) return {error:'denied'};
    const current = requestDigest(request,plan);
    if (record.until <= now() || record.hash !== current) return {error:'stale',issues:plan.issues};
    if (plan.issues.some(i => i.level === 'block') || (plan.issues.some(i => i.level === 'switch') ? choice !== 'switch' : choice !== 'proceed'))
      return {error:'conflict',issues:plan.issues};
    tokens.delete(token);
    return {ok:true, issues:plan.issues};
  }
  function rpc(method, args, ctx) {
    if (method === 'status') return status(args.service);
    if (method === 'outcome') {
      const entry = switchResults.get(args.token) || tokens.get(args.token);
      if (!entry || entry.until <= now()) return {error:'stale'};
      return entry.sid === ctx.sid ? (entry.result || {pending:true}) : {error:'denied'};
    }
    const request = args.request;
    if (!request || typeof request.service !== 'string' || typeof request.action !== 'string') return {error:'invalid'};
    if (method === 'preview') {
      const {managed,issues,error,state} = assessments(request,ctx);
      if (!managed || error) return error ? {error} : {managed:false,issues:[]};
      for (const [key,p] of tokens) if (p.until <= now()) tokens.delete(key);
      for (const [key,p] of switchResults) if (p.until <= now()) switchResults.delete(key);
      const token = randomBytes(16).toString('hex');
      tokens.set(token,{sid:ctx.sid,until:now()+120000,hash:requestDigest(request,{managed,issues,...(state === undefined ? {} : {state})})});
      return {managed:true,issues,token};
    }
    if (method !== 'apply') return {error:'invalid'};
    const allowed = checked(args,ctx);
    if (!allowed.ok) return allowed;
    // Like the device, keep every accepted result readable by its token.
    const result = effect(request,allowed,ctx);
    switchResults.set(args.token,{sid:ctx.sid,until:now()+120000,result});
    return result;
  }
  function effect(request, allowed, ctx) {
    const {service,action} = request;
    if (service === 'wireguard') {
      device.rpc('network.interface.' + request.id,action,{});
      return {ok:true, ...status(service)};
    }
    if (service === 'uci') { native('apply',{timeout:90,rollback:true},ctx); return {ok:true}; }
    if (service === 'frp') {
      const result = device.command('/usr/libexec/openwrt-panel-frp-config',[request.id,request.action]);
      return result.code === 0 ? {ok:true,output:result.stdout} : {error:'failed'};
    }
    if (service === 'docker' || service === 'operation') {
      const result = service === 'docker'
        ? device.command('/usr/libexec/openwrt-panel-docker',[action,...request.args])
        : device.command('/usr/libexec/openwrt-panel-ops',['run',request.id,Buffer.from(JSON.stringify(request.values)).toString('base64')]);
      return result.code === 0 ? {ok:true,output:result.stdout} : {error:'failed'};
    }
    if (service === 'history') return {error:'invalid'};
    const boot = ['enable','disable'].includes(action), field = boot ? 'enabled' : 'running';
    const peers = allowed.issues.filter(i => i.level === 'switch').map(i => i.owner);
    for (const peer of peers) services[peer][field] = false;
    services[service][field] = !['disable','stop'].includes(action);
    history().service({object:service, action, outcome:'applied', peers, user:ctx.s.username});
    return { ok:true,...status(service) };
  }
  function checkHook(request,args,ctx) {
    if (args.guardToken) return checked({request,token:args.guardToken,choice:args.guardChoice},ctx);
    const plan = assessments(request,ctx);
    return plan.error || plan.issues?.length ? {error:plan.error || 'conflict',issues:plan.issues} : {ok:true};
  }
  function direct(request,ctx) {
    const plan = assessments(request,ctx), issue = plan.issues?.find(entry => entry.level !== 'warn');
    return plan.error || (issue && [issue.code,issue.owner,issue.resource].join(' '));
  }
  function directCommand(command,params,ctx) {
    const [verb,id,encoded] = params;
    if (command === '/usr/libexec/openwrt-panel-docker' && ['create','start','restart'].includes(verb))
      return direct({service:'docker',action:verb,args:params.slice(1)},ctx);
    if (command === '/usr/libexec/openwrt-panel-frp-config' && ['native','uci'].includes(id))
      return direct({service:'frp',id:verb,action:id},ctx);
    if (command === '/usr/libexec/openwrt-panel-ops' && verb === 'run' && guardedOperations.has(id)) {
      try { return direct({service:'operation',action:'run',id,values:JSON.parse(Buffer.from(encoded,'base64'))},ctx); }
      catch { return 'invalid'; }
    }
  }
  return {rpc, checkHook, direct, directCommand};
}
