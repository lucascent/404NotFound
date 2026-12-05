'use strict';
import * as fs from 'fs';
import {sha256} from 'digest';
import * as R from './openwrt-panel-service-rules.uc';
import {bindings, committed, configured, environment, command} from './openwrt-panel-service-state.uc';
import {desired,providers,verify,externalChecks,adguardContact} from '/usr/share/openwrt-panel/dns-plan.uc';
import {openStore,uciPackage,allowed} from './openwrt-panel-history-store.uc';
import {parseRaw} from './openwrt-panel-history-restore.uc';

export function canonical(v) {
	if (type(v)=='object') return '{'+join(',',map(sort(keys(v)),k=>sprintf('%J',k)+':'+canonical(v[k])))+'}';
	if (type(v)=='array') return '['+join(',',map(v,canonical))+']';
	return sprintf('%J',v);
};
export const digest=v=>sha256(canonical(v));
const core=['network','firewall','dnsmasq','dropbear','uhttpd'];
const fromPackage={dhcp:'dnsmasq',upnpd:'miniupnpd'};
const configOf={dnsmasq:'dhcp',miniupnpd:'upnpd',wireguard:'network',wsdd2:'ksmbd'};
export const configName=n=>configOf[n]||n;
const immediate=a=>a in ['start','restart','reload','boot'];
export const lifecycle=a=>immediate(a)||a in ['enable','stop','disable'];
export function recognized(r) {
	if (type(r)!='object' || type(r.service)!='string' || type(r.action)!='string') die('invalid');
	if (exists(R.units,r.service)) return lifecycle(r.action);
	if (r.service=='wireguard' && r.action in ['up','down']) return true;
	if (r.service=='operation' && r.action=='run') return exists(R.operationOwners,r.id);
	if (r.service=='docker') return r.action in ['create','start','restart'];
	if (r.service=='frp') return r.action in ['native','uci'] && r.id in ['frpc','frps'];
	return r.service=='uci' && r.action=='apply' || r.service=='history' && r.action=='restore';
};
function view(c) {
	return { get_all:(p,s)=>s==null?c[p]:c[p]?.[s], get:(p,s,k)=>k==null?c[p]?.[s]?.['.type']:c[p]?.[s]?.[k],
		foreach:(p,t,fn)=>{for(let r in R.rows(c,p,t)) fn(r);} };
}
function finding(level,code,owner,resource) {return R.issue(level,code,{owner,kind:'misc',scope:resource});}
function dnsError(e,n) {
	let d={}; try {d=json(e.message);} catch (_) {}
	return finding('block',d.error=='cycle'?'dns_loop':d.error=='conflict'?'dns_owner':d.error=='legacy'?'dns_legacy':'unknown_config',
		d.owner||n,d.instance||d.resource||'DNS');
}
function frpClaims(c,n,req) {
	let out=[];
	const nativeMode=req?.service=='frp' && req.id==n ? req.action=='native' : !!fs.stat('/etc/openwrt-panel/'+n+'.previous');
	if (!nativeMode) return null;
	try {
		const conf=json(fs.readfile('/etc/openwrt-panel/'+n+'.json')); if (type(conf)!='object') die('invalid');
		if (n=='frps') for (let k in ['bindPort','kcpBindPort','quicBindPort','vhostHTTPPort','vhostHTTPSPort','tcpmuxHTTPConnectPort'])
			if (conf[k] || k=='bindPort') R.listen(out,n,conf.bindAddr,conf[k]||7000,k in ['kcpBindPort','quicBindPort']?'udp':'tcp');
		if (conf.webServer?.port) R.listen(out,n,conf.webServer.addr||'127.0.0.1',conf.webServer.port,'tcp');
		if (length(conf.includes||[])) push(out,{kind:'unknown',owner:n,scope:'includes'});
	} catch (_) {push(out,{kind:'unknown',owner:n,scope:'FRP JSON'});}
	return out;
}
function adguard(c,out) {
	if (!c.adguardhome?.config) return;
	const settings=c.adguardhome.config,path=settings.config||settings.config_file||'/etc/adguardhome/adguardhome.yaml';
	if (fs.realpath(path)!=path || fs.stat(path)?.type!='file' || fs.stat(path).size>1048576) {
		R.listen(out,'adguardhome','*',3000,'tcp');
		if (fs.stat(path)) push(out,{kind:'unknown',owner:'adguardhome',scope:'AdGuard Home YAML'});
		return;
	}
	// Read only the scalar/list fields written by the AdGuard Home console.
	const raw=fs.readfile(path)||'', dns=[], dhcp={}; let top='',section='',port,admin,uncertain=false;
	for (let line in split(raw,'\n')) {
		const head=match(line,/^([a-z_]+):/); if (head) {top=head[1];section='';continue;}
		const field=match(line,/^  ([a-z_]+):[[:space:]]*(.*)$/);
		if (field) {
			section=field[1]; const val=trim(replace(field[2],/[[:space:]]+#.*$/,''));
			if (top=='http' && section=='address') admin=val;
			if (top=='dns' && section=='port') port=int(val);
			if (top=='dns' && section=='bind_hosts' && val) uncertain=true;
			if (top=='dhcp') dhcp[section]=val;
		} else if (top=='dns' && section=='bind_hosts') {
			const ip=match(line,/^[[:space:]]*-[[:space:]]*["']?([0-9a-fA-F:.]+)["']?[[:space:]]*$/)?.[1];
			if (ip) push(dns,ip);
		}
	}
	const m=match(admin||'',/^(\[([^]]+)\]|([^:]*)):(\d+)$/);
	if (m) R.listen(out,'adguardhome',m[2]||m[3],m[4],'tcp');
	if (port) for (let addr in length(dns)?dns:['*']) R.listen(out,'adguardhome',addr,port,'udp tcp');
	if (dhcp.enabled=='true') push(out,{kind:'dhcp',owner:'adguardhome',scope:dhcp.interface_name||'*'});
	if (uncertain || !m || !port) push(out,{kind:'unknown',owner:'adguardhome',scope:'AdGuard Home YAML'});
}
function deviceTimers(all) {
	// Only literal, persistent hdparm timers for an identifiable block device
	// can be attributed. Never execute crontab or user scripts to discover them.
	for (let p in ['/etc/rc.local','/etc/crontabs/root']) for(let line in split(fs.readfile(p)||'','\n')) {
		if (match(line,/^[[:space:]]*#/)) continue;
		const m=match(line,/(^|[[:space:]])([^[:space:]]*\/)?hdparm[[:space:]]+-S[[:space:]]*([0-9]+)[[:space:]]+\/dev\/([a-zA-Z0-9_-]+)([[:space:]]|$)/);
		if (m && int(m[3])>0) push(all,{kind:'disk',owner:'system',scope:m[4]});
	}
}
function resources(c,ctx,req,bus) {
	const dev={...ctx.devices};
	for(let row in R.rows(c,'network','interface')) if (row.device && index(row.device,'@')!=0) dev[row['.name']]=row.device;
	let all=R.claims(c,{...ctx,devices:dev}), plans={}, errors={}, cv=view(c);
	for (let n in providers) if (length(keys(c[n]||{}))) {
		try {
			let p=desired(n,cv,bus);plans[n]=p;
			for (let id in p.instances) push(all,{owner:n,kind:'dns',scope:id});
			for (let dev in p.intercept) push(all,{owner:n,kind:'intercept',scope:dev});
			if ((length(p.instances) || length(p.ruleInstances||[])) && index(fs.readfile('/etc/init.d/dnsmasq')||'','panel_dns_generation')<0)
				errors[n]=finding('block','unknown_config','dnsmasq','dnsmasq-runtime-projection');
			verify(n,p,[],cv); externalChecks(cv,p);
		} catch(e) {errors[n]=dnsError(e,n);}
	}
	// A manual Samba configuration supersedes UCI. Its scope must be
	// reviewed explicitly rather than stopping a guessed peer.
	if (fs.stat('/etc/samba/smb.conf') && fs.realpath('/etc/samba/smb.conf')!='/var/etc/smb.conf'
	    && fs.realpath('/etc/samba/smb.conf')!='/tmp/etc/smb.conf')
		push(all,{kind:'unknown',owner:'samba4',scope:'/etc/samba/smb.conf'});
	if (fs.stat('/etc/ksmbd/ksmbd.conf') && fs.realpath('/etc/ksmbd/ksmbd.conf')!='/var/etc/ksmbd/ksmbd.conf' &&
	    fs.realpath('/etc/ksmbd/ksmbd.conf')!='/tmp/etc/ksmbd/ksmbd.conf')
		push(all,{kind:'unknown',owner:'ksmbd',scope:'/etc/ksmbd/ksmbd.conf'});
	for (let n in ['frpc','frps']) {
		const native=frpClaims(c,n,req); if (native!=null) all=[...filter(all,r=>r.owner!=n),...native];
	}
	adguard(c,all);deviceTimers(all);
	if (length(keys(c.lucky||{}))) {
		const res=command(['/usr/libexec/openwrt-panel-service','console-address','lucky']);
		R.listen(all,'lucky','*',int(split(res.output,'\n')[0])||16601,'tcp');
	}
	for (let row in R.rows(c,'dhcp','dhcp')) if (!R.present(row.ignore) && row.interface && (row.dhcpv4||'server')=='server')
		push(all,{kind:'dhcp',owner:'dnsmasq',scope:ctx.devices[row.interface]||row.interface});
	const turbo=c.turboacc?.config;
	if (turbo?.fastpath && turbo.fastpath!='disabled') push(all,{kind:'offload',owner:'turboacc',scope:'*'});
	let flags={};for(let n in keys(R.units)) flags[n]=configured(n,c);
	return {all,plans,errors,flags,adguard:adguardContact(cv,bus)};
}
function active(n,ctx,boot) {
	if (n in core || n=='system' || n=='wireguard' && boot) return true;
	return boot ? ctx.states[n]?.enabled : ctx.states[n]?.running;
}
function overlap(n,wanted,res,ctx,boot) {
	const taken=filter(res.all,r=>r.owner!=n && res.flags[r.owner]!==false &&
		(r.owner=='wireguard' ? (boot?r.auto!==false:!!ctx.up[r.section]) : active(r.owner,ctx,boot)));
	if (!boot) {
		for (let r in ctx.runtime) {
			if (r.owner==n) continue;
			// docker-proxy and the kernel both describe the same publication.
			if (r.owner=='docker' && length(filter(ctx.runtime,k=>index(k.owner,'docker:')==0 && r.lo==k.lo && r.proto==k.proto && R.addressOverlap(k.addr,r.addr,ctx.dual)))) continue;
			push(taken,r);
		}
	}
	let out=R.compare(wanted,taken,ctx);
	if (res.errors[n]) push(out,res.errors[n]);
	if (n=='ddns' && length(filter(wanted,x=>x.kind=='ddns')) && active('lucky',ctx,boot))
		push(out,finding('warn','unknown_config','lucky','DDNS'));
	if (n=='lucky' && active('ddns',ctx,boot) && length(filter(res.all,x=>x.owner=='ddns' && x.kind=='ddns')))
		push(out,finding('warn','unknown_config','ddns','DDNS'));
	if (res.plans[n]) {
		let peers=[];if (res.adguard && !boot) push(peers,res.adguard);
		for(let peer in keys(res.plans)) if(peer!=n && active(peer,ctx,boot)) push(peers,{owner:peer,plan:res.plans[peer]});
		try { verify(n,res.plans[n],peers,ctx.cursor); } catch(e) {push(out,dnsError(e,n));}
		for (let legacy in ctx.dns?.legacy||[]) if (legacy.pointing && legacy.owner!=n && legacy.instance in res.plans[n].instances)
			push(out,finding('block','dns_legacy',legacy.owner,legacy.instance));
	}
	return R.uniqueIssues(out);
}
export function currentIssues(n,c,ctx,bus) {
	ctx.cursor=view(c);
	const res=resources(c,ctx,null,bus), own=filter(res.all,x=>x.owner==n);
	let issues=[];
	for (let boot in [false,true]) if (active(n,ctx,boot)) {
		let wanted=n=='wireguard'?filter(own,x=>boot?x.auto!==false:ctx.up[x.section]):own;
		for (let i in overlap(n,wanted,res,ctx,boot)) push(issues,{...i,phase:boot?'boot':'runtime'});
	}
	return R.uniqueIssues(issues);
};
function staged(req,bus,sid,base) {
	const actual=bus.call('uci','changes',{ubus_rpc_session:sid});
	if (!actual || bus.error(true)) die('denied');
	const names=sort(filter(keys(actual.changes||{}),n=>length(actual.changes[n])));
	let next={...base};
	for (let n in names) {
		if (!(n in R.packages)) continue;
		const resp=bus.call('uci','get',{config:n,ubus_rpc_session:sid});
		if (!resp || bus.error(true)) die('denied');
		next[n]=resp.values||{};
	}
	return {next,names,version:digest(actual.changes||{})};
}
function restored(req,base) {
	const db=openStore(true); let next={...base},names=[], warnings=[];
	try {
		const current=db.capture(), old=db.info(req.id);
		if (req.expected!=current.fingerprint) die('stale');
		if (req.path && !allowed(req.path)) die('denied');
		const paths=req.path?[req.path]:keys({...current.manifest,...old.manifest});
		for (let p in paths) if (current.manifest[p]!=old.manifest[p]) {
			const n=uciPackage(p);
			if (n) {
				push(names,n);
				if (!(n in R.packages)) continue;
				let sections={}; for (let row in parseRaw(old.manifest[p]?db.contents(old.manifest[p]):null)) sections[row['.name']]=row;
				next[n]=sections;
			} else {
				const owner=match(p,/^\/etc\/(mosdns|qosify|sqm|openclash|netifyd|suricata|lldpd|banip|cloudflared)(\/|\.)/)?.[1] ||
					match(p,/^\/etc\/openwrt-panel\/(frpc|frps)\./)?.[1];
				if (owner) push(warnings,finding('warn','unknown_config',owner,p));
			}
		}
		db.close();return {next,names,warnings,version:old.fingerprint+current.fingerprint};
	} catch (e) {db.close();die(e.message);}
}
function opClaims(r,ctx) {
	const v=r.values||{},n=R.operationOwners[r.id],out=[];
	switch(r.id) {
	case 'iperf-server':
		const v6only=v.family=='--version6';
		R.listen(out,n,v.bind||(v6only?'::':v.family=='--version4'?'0.0.0.0':'*'),v.port||5201,'tcp',{v6only});
		break;
	case 'suri-nfq': for (let q in R.list(v.queue||'0')) push(out,{owner:n,kind:'nfqueue',scope:''+q});break;
	case 'lucky-port': R.listen(out,n,'*',v.port,'tcp');break;
	case 'ts-set':
		for (let prefix in R.list(v.routes)) if (index(prefix,'/')>=0) push(out,{owner:n,kind:'route',scope:prefix});
		break;
	// Serve/Funnel listen inside the tailnet. Local host ports are independent.
	}
	return out;
}
function eligible(n,peer,code,wanted,res,c) {
	if (code=='qdisc' && n in ['sqm','qosify'] && peer in ['sqm','qosify']) {
		const scopes=id=>sort(map(filter(res.all,x=>x.owner==id && x.kind=='queue'),x=>x.scope+'/'+x.detail));
		let a=scopes(n),b=scopes(peer);return length(a)>0 && canonical(a)==canonical(b);
	}
	if (code=='smb_port' && !length(filter(res.all,x=>x.kind=='unknown' && x.owner in [n,peer]))) return (n=='ksmbd'&&peer=='samba4')||(n=='samba4'&&peer=='ksmbd');
	if (code=='dns_owner' && n in ['mosdns','https-dns-proxy'] && peer in ['mosdns','https-dns-proxy']) {
		const a=res.plans[n],b=res.plans[peer];
		if (!a || !b || !length(a.instances) || canonical(sort([...a.instances]))!=canonical(sort([...b.instances]))) return false;
		// Removing the old process also removes its independent DNS listeners.
		// Preserve split-domain exceptions and chains pointing at that endpoint.
		for(let upstream in b.upstreams||[]) {
			if (upstream in (a.forwards||[])) return false;
			for(let row in R.rows(c,'dhcp','dnsmasq'))
				for(let srv in R.list(row.server)) if (index(srv,'/')>=0 && split(srv,'/')[-1]==upstream) return false;
		}
		return true;
	}
	return false;
}
export function plan(r,bus,sid) {
	const c=committed(), ctx=environment(c,bus,true); ctx.cursor=view(c);
	const n=r.service, a=r.action;
	let findings=[], stamp, owner=n, res=resources(c,ctx,null,bus), peers=[];
	if (n=='wireguard') {
		const name=r.id;
		if (!match(name||'',/^[a-zA-Z0-9_]{1,63}$/) || c.network?.[name]?.['.type']!='interface' || c.network[name].proto!='wireguard') die('invalid');
		let wanted=filter(res.all,x=>x.owner==n && x.section==name);
		if (a=='up') {
			for(let other in filter(res.all,x=>x.owner==n && x.section!=name && ctx.up[x.section])) {
				for(let i in R.compare(wanted,[other],ctx)) push(findings,i);
			}
			for(let i in overlap(n,wanted,res,ctx,false)) push(findings,i);
		}
		stamp=[ctx.up[name],wanted,digest(c.network[name])];
	} else if (n=='uci'||n=='history') {
		const delta=n=='uci'?staged(r,bus,sid,c):restored(r,c);
		const next=resources(delta.next,ctx,null,bus);
		const edited={}; for(let k in delta.names) if(k in R.packages) {edited[fromPackage[k]||k]=true;if(k=='network')edited.wireguard=true;}
		// Include dependent owners when a change (e.g. a dnsmasq instance or
		// device name) alters their derived resources.
		for(let k in keys(ctx.states)) if (digest(filter(res.all,r=>r.owner==k))!=digest(filter(next.all,r=>r.owner==k)) || digest(res.errors[k])!=digest(next.errors[k])) edited[k]=true;
		for(let k in keys(edited)) {
			const after=filter(next.all,r=>r.owner==k),before=filter(res.all,r=>r.owner==k);
			for(let boot in [false,true]) {
				const live = (x,configs) => k!='wireguard' || (boot ? configs.network?.[x.section]?.auto!='0' : ctx.up[x.section]);
				ctx.cursor=view(c);let old=res.flags[k]===false && next.flags[k]===true ? [] : overlap(k,filter(before,x=>live(x,c)),res,ctx,boot);
				ctx.cursor=view(delta.next);let added=R.changesOnly(overlap(k,filter(after,x=>live(x,delta.next)),next,ctx,boot),old);
				for (let i in added) {
					if (next.flags[k]===false || !active(k,ctx,boot) && (boot || !ctx.intent[k])) i={...i,level:'warn'};
					push(findings,i);
				}
			}
		}
		for(let i in delta.warnings||[]) push(findings,i);
		stamp=[delta.version];
	} else {
		let wanted=[], boot=a=='enable';
		if (exists(R.units,n)) {
			const state=ctx.states[n];
			if (!state.installed) die('unavailable');
			if (a in ['disable','stop']) return {issues:[],stamp:digest([state.enabled,state.running]),peers:[],owner:n};
			wanted=filter(res.all,x=>x.owner==n);
			if (n in providers && !boot && fs.access('/usr/libexec/openwrt-panel-dns','x')) {
				const probe=command(['/usr/libexec/openwrt-panel-dns','check',n]);
				if (probe.code) res.errors[n]=dnsError({message:probe.output},n);
			}
			if (state.configured===false) push(findings,finding('block','not_configured',n,R.units[n]));
		} else if (n=='docker') {
			if (type(r.args)!='array' || length(r.args)!=(a=='create'?6:1)) die('invalid');
			for(let v in r.args) if (type(v)!='string'||length(v)>512||match(v,/[[:cntrl:]]/)) die('invalid');
			owner='docker:'+(a=='create'?'new':substr(r.args[0],0,12));
			if (a=='create') {
				if (r.args[5]!='-') {const p=split(r.args[5],':');if(length(p)!=3) die('invalid');R.listen(wanted,owner,p[0],p[1],'tcp');}
			} else {wanted=bindings(r.args[0]);if (wanted==null) die('unavailable');}
		} else if (n=='operation') {
			if (type(r.values)!='object') die('invalid');
			owner=R.operationOwners[r.id]; wanted=opClaims(r,ctx);
			if (r.id in ['sqm-start','qos-reload','qos-check_devices','frpc-reload']) wanted=filter(res.all,x=>x.owner==owner);
			const v=r.values;
			if (r.id in ['ts-up','zt-join','mwan-ifup'] || r.id=='zt-set' && match(v.setting||'',/allow(Default|Managed|Global|DNS)=1/i) ||
			    r.id=='ts-set' && (v.exit && v.exit!='@clear' || R.present(v.accept) || R.present(v.dns) || R.present(v.advertise)))
				push(findings,finding('warn','route_overlap',owner,'VPN / routing policy'));
		} else if (n=='frp') {
			owner=r.id;
			const replacement=resources(c,ctx,r,bus);
			if (a=='uci' && fs.stat('/etc/openwrt-panel/'+owner+'.previous')) {
				let restoredConfig={};
				for(let row in parseRaw(fs.readfile('/etc/openwrt-panel/'+owner+'.previous'))) restoredConfig[row['.name']]=row;
				wanted=filter(R.claims({...c,[owner]:restoredConfig},ctx),x=>x.owner==owner);
			} else wanted=filter(replacement.all,x=>x.owner==owner);
		}
		let candidates=overlap(n=='operation' && r.id=='iperf-server'?'iperf-server':owner,wanted,res,ctx,boot);
		for(let i in candidates) {
			if (n=='operation' && r.id=='lucky-port' && !ctx.states.lucky?.running || n=='docker' && a=='create' || n=='frp' && !ctx.states[owner]?.running) i={...i,level:'warn'};
			if (exists(R.units,n) && a in ['start','restart','enable'] && i.level=='block' && eligible(n,i.owner,i.code,wanted,res,c)) {
				i={...i,level:'switch'};if (!(i.owner in peers)) push(peers,i.owner);
			}
			push(findings,i);
		}
		stamp=[wanted,digest(c[configName(owner)]),ctx.states[owner]?.running,ctx.states[owner]?.enabled,map(peers,p=>[p,ctx.states[p].running,ctx.states[p].enabled,digest(c[configName(p)])])];
	}
	const issues=R.uniqueIssues(findings);
	return {issues,stamp:digest([stamp,issues]),peers,owner};
};
