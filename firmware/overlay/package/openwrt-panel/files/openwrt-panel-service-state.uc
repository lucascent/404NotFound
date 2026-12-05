'use strict';
import * as fs from 'fs';
import { cursor } from 'uci';
import { units, taskPrograms, packages, rows, list, present, listen, forward, normalizedAddress } from './openwrt-panel-service-rules.uc';

export function command(argv, trusted) {
	// popen takes a shell string. Every argument, including administrator edits,
	// is passed literally. The environment gate is only set by a lock owner.
	const quote = s => "'" + replace(''+s, /'/g, "'\\''") + "'";
	const pipe=fs.popen((trusted?'OPENWRT_PANEL_GUARD_ACTIVE=1 ':'')+join(' ',map(argv,quote))+' 2>/dev/null','r');
	if (!pipe) return {code:1,output:''};
	const output=pipe.read('all'), code=pipe.close();
	return {code,output};
};
function info(argv) {
	const r=command(argv); if (r.code) return null;
	try {return json(r.output);} catch (_) {return null;}
}
export function committed() {
	const cur=cursor('/etc/config','/tmp/.panel-history-no-deltas'), c={};
	for (let name in packages) c[name]=cur.get_all(name)||{};
	return c;
};
const jobs={tcpdump:['tcp-capture'], iperf3:['iperf-server','iperf-client'],flent:['flent-run','flent-batch'],
	p0f:['p0f-live','p0f-pcap'],suricata:['suri-nfq','suri-afpacket','suri-live','suri-pcap']};
function activeJob(id) {
	const base='/tmp/openwrt-panel-jobs/'+id;
	if (fs.stat(base+'/code')) return false;
	const stamp=list(trim(fs.readfile(base+'/owner')||''));
	if (length(stamp)!=2 || !match(stamp[0],/^[0-9]+$/)) return false;
	const stat=fs.readfile('/proc/'+stamp[0]+'/stat')||'';
	const fields=list(trim(substr(stat,rindex(stat,')')+1)));
	return fields[0]!='Z' && fields[19]!=null && fields[19]==stamp[1];
}
const flagConfig={mosdns:['mosdns','mosdns','enabled'],lucky:['lucky','lucky','enabled'],miniupnpd:['upnpd','upnpd','enabled'],
	'ddns':['ddns','service','enabled'],'hd-idle':['hd-idle','hd-idle','enabled'],sqm:['sqm','queue','enabled']};
export function configured(name,c) {
	if (flagConfig[name]) {
		const spec=flagConfig[name], key=spec[2], all=rows(c,spec[0],spec[1]);
		return length(all) ? !!length(filter(all,r=>present(r[key]))) : false;
	}
	if (name=='banip') return present(c.banip?.global?.ban_enabled);
	if (name=='cloudflared') return !!length(filter(rows(c,'cloudflared','cloudflared'),r=>present(r.enabled) && (r.token || r.config && fs.stat(r.config))));
	if (name=='openclash') return present(c.openclash?.config?.enable) && !!length(fs.glob('/etc/openclash/config/*.[yY][aA][mM][lL]')||[]) || present(c.openclash?.config?.enable) && !!length(fs.glob('/etc/openclash/config/*.yml')||[]);
	if (name=='homeproxy') {
		const client=c.homeproxy?.config||{};
		return !!(client.main_node && client.main_node!='nil' || client.routing_mode=='custom' ||
			present(c.homeproxy?.server?.enabled) && length(filter(rows(c,'homeproxy','server'),r=>present(r.enabled)&&r.port)));
	}
	if (name=='qosify') return !!length(filter(rows(c,'qosify'),r=>(r['.type'] in ['interface','device']) && !present(r.disabled)));
	if (name=='https-dns-proxy') return !!length(filter(rows(c,name,'https-dns-proxy'),r=>r.resolver_url));
	if (name=='internet-detector') return c[name]?.config?.mode!='0' && !!length(filter(rows(c,name,'instance'),r=>present(r.enabled)));
	if (name=='wireguard') return !!length(filter(rows(c,'network','interface'),r=>r.proto=='wireguard'));
	if (name=='turboacc') {
		const fw=rows(c,'firewall','defaults')[0]||{}, mode=c.turboacc?.config?.fastpath;
		return !!(mode && mode!='disabled' || int(fw.flow_offloading)>0 || int(fw.fullcone)>0 || present(fw.fullcone6) || fw.tcpcca in ['bbr','reno']);
	}
	return null;
};
function existsProgram(name) {
	for (let d in ['/usr/sbin','/usr/bin','/bin','/sbin']) if (fs.access(d+'/'+name,'x')) return true;
	return false;
}
function engineReady() {
	const path='/var/run/docker.sock';
	if (!fs.stat(path)) return false;
	const socket=require('socket'), sock=socket.create(socket.AF_UNIX,socket.SOCK_STREAM|socket.SOCK_NONBLOCK);
	if (!sock) return false;
	let ok=false;
	try {
		if (sock.connect(path) && sock.send('GET /_ping HTTP/1.0\r\nHost: localhost\r\n\r\n') &&
		    (socket.poll(300,[sock,socket.POLLIN])?.[0]?.[1] & socket.POLLIN))
			ok=!!match(sock.recv(1024)||'',/^HTTP\/1\.[01] 200 /);
	} catch (_) {}
	sock.close();return ok;
}
// Init scripts that predate procd register no instance. Observe the daemon.
const plainDaemons={netserver:'netserver'};
function daemonRunning(comm) {
	for (let path in fs.glob('/proc/[0-9]*/comm')||[]) if (trim(fs.readfile(path)||'')==comm) return true;
	return false;
}
// fw4 creates a flowtable only when a firewall zone has a usable physical
// device. Use the same zone devices and existence check as its resolver.
function noOffloadDevice() {
	let zones;
	try { zones=json(fs.readfile('/var/run/fw4.state')).zones; } catch (_) { return false; }
	if (type(zones)!='array') return false;
	for (let zone in zones) for (let dev in zone.related_physdevs||[])
		if (fs.access('/sys/class/net/'+dev)) return false;
	return true;
}
export function statusOf(name,c,ctx) {
	const unit=exists(units,name), task=exists(taskPrograms,name), installed=unit ? !!fs.access('/etc/init.d/'+name,'x') : task && existsProgram(taskPrograms[name]);
	let running=false, starting=false, waitingForDevice=false, kind=unit?'service':'task', active=[];
	for (let n in keys(ctx.services?.[name]?.instances||{})) if (ctx.services[name].instances[n].running) push(active,n);
	running=!!length(active);
	if (plainDaemons[name]) {
		running=daemonRunning(plainDaemons[name]);active=running?[plainDaemons[name]]:[];
	} else if (name=='dockerd' && running && ctx.engineChecked) {
		running=!!ctx.engineReady;starting=!running;
	} else if (name=='qosify') {
		kind='queue';active=[];
		for(let group in ['devices','interfaces']) for(let row in values(ctx.qos?.[group]||{}))
			if (row.active && row.ifname && !(row.ifname in active)) push(active,row.ifname);
	} else if (name=='sqm') {
		active=map(fs.glob('/var/run/sqm/*.state')||[],p=>replace(fs.basename(p),/\.state$/,''));
		running=!!length(active); kind='queue';
	} else if (name=='wireguard') {
		active=filter(keys(ctx.devices),id=>ctx.protocols[id]=='wireguard' && ctx.up[id]); running=!!length(active); kind='interface';
	} else if (name=='turboacc') {
		const fw=rows(c,'firewall','defaults')[0]||{};
		active=[];
		if (installed && int(fw.flow_offloading)>0) {
			if (command(['/usr/sbin/nft','list','flowtable','inet','fw4','ft']).code==0) push(active,'flow_offloading');
			else if (ctx.turboWanted && int(fw.flow_offloading)==1) waitingForDevice=noOffloadDevice();
		}
		if (installed && (int(fw.fullcone)>0 || present(fw.fullcone6))) {
			const nat=info(['/usr/libexec/luci-turboacc-status'])?.nat_mode;
			if (nat in ['fullcone','nat1']) push(active,nat);
		}
		if (installed && fw.tcpcca in ['bbr','reno'] && trim(fs.readfile('/proc/sys/net/ipv4/tcp_congestion_control')||'')==fw.tcpcca) push(active,fw.tcpcca);
		for (let module in ['fast_classifier','shortcut_fe_cm']) if (installed && fs.stat('/sys/module/'+module)) push(active,module);
		kind='kernel'; running=!!ctx.turboWanted && !!length(active);
	} else if (task) { active=filter(jobs[name]||[],activeJob);running=!!length(active); }
	const enabled=unit ? !!length(fs.glob('/etc/rc.d/S[0-9][0-9]'+name)||[]) : null;
	return {managed:unit||task,installed,running,starting,enabled,configured:configured(name,c),kind,active,
		wanted:name=='turboacc' ? !!ctx.turboWanted : null, waitingForDevice,
		migrationPending:name in ctx.migration, issues:[]};
};
const aliases={'smbd':'samba4','nmbd':'samba4','ksmbd.mountd':'ksmbd','AdGuardHome':'adguardhome','mihomo':'openclash','tailscaled':'tailscale','zerotier-one':'zerotier','docker-proxy':'docker','frps':'frps'};
function socketClaims(ctx) {
	let out=[],inodes={};
	for (let item in ['tcp','udp','tcp6','udp6']) {
		for (let line in split(trim(fs.readfile('/proc/net/'+item)||''),'\n')) {
			const f=list(trim(line)), port=split(f[1]||'',':');
			if (length(f)<10 || length(port)!=2 || (substr(item,0,3)=='tcp'?f[3]!='0A':f[3]!='07')) continue;
			let bytes=[];
			for (let i=0;i<length(port[0]);i+=8) for (let j=3;j>=0;j--) push(bytes,hex(substr(port[0],i+j*2,2)));
			if (!(length(bytes) in [4,16])) continue;
			listen(out,'unknown',arrtoip(bytes),hex(port[1]),substr(item,0,3),{inode:f[9]});
			inodes[f[9]]=true;
		}
	}
	const owners={};
	for (let dir in fs.glob('/proc/[0-9]*')||[]) {
		const pid=fs.basename(dir),comm=trim(fs.readfile(dir+'/comm')||'');
		let owner=ctx.pids[pid] || aliases[comm] || (exists(units,comm) || comm in ['dnsmasq','dropbear','uhttpd','iperf3'] ? comm : 'unknown');
		if (comm=='sing-box' && index(fs.readfile(dir+'/cmdline')||'','/homeproxy/')>=0) owner='homeproxy';
		for (let fd in fs.glob(dir+'/fd/*')||[]) {
			const m=match(fs.readlink(fd)||'',/^socket:\[([0-9]+)\]$/);
			if (m && inodes[m[1]] && (!owners[m[1]] || owner!='unknown')) owners[m[1]]=owner;
		}
	}
	const kernelSmb=ctx.states.ksmbd?.running && fs.stat('/sys/class/ksmbd-control') &&
		fs.realpath('/etc/ksmbd/ksmbd.conf') in ['/tmp/etc/ksmbd/ksmbd.conf','/var/etc/ksmbd/ksmbd.conf'];
	for (let s in out) {
		// ksmbd opens its listener in the kernel. No userspace fd owns it.
		// A userspace socket with an unidentified process remains unknown.
		s.owner=owners[s.inode] || (kernelSmb && s.proto=='tcp' && s.lo==445 ? 'ksmbd':'unknown');
		delete s.inode;
	}
	return out;
}
export function bindings(id) {
	if (!match(id||'',/^[a-f0-9]{64}$/)) return null;
	const result=command(['/usr/bin/docker','--host','unix:///var/run/docker.sock','container','inspect','--format','{{json .HostConfig.PortBindings}}',id]);
	if (result.code) return null;
	let b;try {b=json(result.output)||{};} catch(_) {return null;}
	let out=[];for (let key in keys(b)) for (let v in b[key]||[]) {
		const p=split(key,'/');listen(out,'docker:'+substr(id,0,12),v.HostIp,v.HostPort,p[1]);
	}
	return out;
};
function publications(ctx,bus) {
	let out=[];
	if (ctx.states.dockerd?.running || fs.stat('/var/run/docker.sock')) {
		const ids=command(['/usr/bin/docker','--host','unix:///var/run/docker.sock','ps','--no-trunc','--format','{{.ID}}']);
		for (let id in list(trim(ids.output))) for(let r in bindings(id)||[]) push(out,r);
	}
	const leases=bus?.call('miniupnpd','list',{})?.rules||[];
	for (let r in leases) forward(out,'miniupnpd','*',r.extport,lc(r.proto||''),'wan',(r.intaddr||'')+':'+r.intport,{remote:r.remote||'*'});
	for (let line in split(trim(fs.readfile('/proc/net/netfilter/nfnetlink_queue')||''),'\n')) {
		const n=list(trim(line))[0]; if (match(n||'',/^[0-9]+$/)) push(out,{owner:'kernel',kind:'nfqueue',scope:n});
	}
	return out;
}
export function environment(c,bus,full,focus) {
	const services=bus?.call('service','list',{})||{};
	let ctx={services,states:{},pids:{},intent:{},devices:{},addresses:{},protocols:{},up:{},dual:trim(fs.readfile('/proc/sys/net/ipv6/bindv6only')||'0')=='0',
		migration:list(fs.readfile('/etc/openwrt-panel/service-migration-pending')||''),runtime:[]};
	ctx.engineChecked=full || focus=='dockerd';
	if (ctx.engineChecked && services.dockerd) ctx.engineReady=engineReady();
	if (services.qosify) ctx.qos=bus?.call('qosify','status',{});
	for (let n in keys(services)) for (let inst in values(services[n].instances||{})) if (inst.running && inst.pid) ctx.pids[''+inst.pid]=n;
	for (let net in bus?.call('network.interface','dump',{})?.interface || []) {
		const id=net.interface; if (!id) continue;
		for (let rt in net.route||[]) if (rt.target && rt.mask>0)
			push(ctx.runtime,{owner:net.proto=='wireguard'?'wireguard':'network',kind:'route',scope:rt.target+'/'+rt.mask,detail:id,section:id});
		ctx.devices[id]=net.l3_device||net.device||id; ctx.up[id]=!!net.up;ctx.protocols[id]=net.proto;
		ctx.addresses[id]=map([...(net['ipv4-address']||[]),...(net['ipv6-address']||[])],v=>v.address);
	}
	ctx.turboWanted=!!fs.access('/usr/libexec/openwrt-panel-runtime','x') && !!fs.access('/etc/init.d/turboacc','x') && command(['/usr/libexec/openwrt-panel-runtime','wanted','turboacc']).code==0;
	for (let n in keys({...units,...taskPrograms})) {
		ctx.states[n]=statusOf(n,c,ctx);
		if (fs.stat('/var/run/openwrt-panel-services/'+n)?.type=='directory') ctx.intent[n]=true;
	}
	if (full) {
		ctx.runtime=[...ctx.runtime,...socketClaims(ctx)];
		for (let r in publications(ctx,bus)) push(ctx.runtime,r);
		ctx.dns=fs.access('/usr/libexec/openwrt-panel-dns','x')?info(['/usr/libexec/openwrt-panel-dns','status']):null;
		for (let n in keys(ctx.dns?.active||{})) for(let id in ctx.dns.active[n].instances||[]) push(ctx.runtime,{owner:n,kind:'dns',scope:id});
		for (let f in fs.glob('/var/run/sqm/*.state')||[]) {
			const iface=replace(fs.basename(f),/\.state$/,'');
			if (fs.stat('/sys/class/net/'+iface)) ctx.states.sqm.running=true;
		}
	}
	return ctx;
};
