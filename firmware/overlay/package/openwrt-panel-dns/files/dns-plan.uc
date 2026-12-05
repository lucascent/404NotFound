'use strict';

import * as fs from 'fs';
import { cursor } from 'uci';

export const providers = ['mosdns', 'openclash', 'homeproxy', 'https-dns-proxy'];
export function some(items,test) { for (let item in items) if (test(item)) return true; return false; };
const words = v => type(v) == 'array' ? v : filter(split(trim(v || ''), /\s+/), s=>!!length(s));
const unique = list => uniq(list);
const yes = v => v in ['1','true','yes','on'];
const enabled = row => !yes(row.disabled) && (row.port ?? '53') != '0';
export function fail(error, details) { die(sprintf('%J',{error,...details})); };
export function configRows(c, name, typeName) {
	let rows = [];
	c.foreach(name, typeName, row => { push(rows, row); });
	return rows;
};
export function committed() { return cursor('/etc/config', '/var/run/openwrt-panel-dns-no-deltas'); };
function ip(address) {
	let bytes = type(address) == 'string' ? iptoarr(address) : null;
	return bytes ? arrtoip(bytes) : null;
}
export function endpoint(addr, port) {
	addr = replace(addr || '', /^\[|\]$/g, '');
	let address = ip(addr);
	if (!address || !match(''+port, /^[0-9]{1,5}$/) || +port < 1 || +port > 65535) fail('invalid',{resource:'dns-listener'});
	return {address, port:+port};
};
function target(e) {
	let address = e.address == '::' ? '::1' : e.address == '0.0.0.0' ? '127.0.0.1' : e.address;
	return address + '#' + e.port;
}
export function scopedInstances(rows, selector) {
	let selected = [];
	for (let key in words(selector)) {
		if (key == '-') continue;
		let r = key == '*' ? rows : match(key,/^\d+$/) ? [rows[+key]] : filter(rows,x=>x['.name']==key);
		if (key != '*' && (!length(r) || !r[0])) fail('invalid',{resource:'dnsmasq-instance',instance:key});
		for (let row in r) if (enabled(row)) push(selected,row['.name']);
	}
	return unique(selected);
};
function bareTarget(text) {
	if (type(text)!='string') return null;
	let parts=split(trim(text),'://'), scheme=length(parts)==2 ? shift(parts) : 'udp';
	if (!(scheme in ['udp','tcp','tls','https','quic','h3']) || length(parts)!=1) return null;
	const address=split(parts[0],'/')[0], port=scheme in ['tls','quic'] ? 853 : scheme in ['https','h3'] ? 443 : 53;
	if (ip(address)) return target(endpoint(address,port));
	const m=match(address,/^(\[[0-9a-fA-F:]+\]|[0-9.]+)([:#]([0-9]+))?$/);
	return m ? target(endpoint(m[1],m[3] || port)) : null;
}
function localEndpoint(text) {
	const m=type(text)=='string' && match(trim(text),/^(\[[0-9a-fA-F:]+\]|[0-9.]*):([0-9]+)$/);
	return m ? endpoint(m[1] || '0.0.0.0',m[2]) : null;
}
function literalServer(row) {
	if (!ip(row.server)) return null;
	const proto=row.type || 'udp';
	let addr=row.server;
	if (index(addr,':')>=0) addr='['+addr+']';
	return proto+'://'+addr+(row.server_port ? ':'+row.server_port : '');
}
function mosForwards(path) {
	const file=fs.stat(path);
	if (file?.type!='file' || file.size>1024*1024) return [];
	let remotes=[], forward=false;
	for (let line in split(fs.readfile(path) || '','\n')) {
		if (match(line,/^\s*-\s+tag:/)) forward=false;
		if (match(line,/^\s*type:\s*['"]?forward['"]?\s*(#.*)?$/)) forward=true;
		const m=forward && match(line,/^\s*-?\s*addr:\s*['"]?([^'"\s]+)['"]?\s*(#.*)?$/);
		if (m) push(remotes,m[1]);
	}
	return remotes;
}
function mosCustom(row) {
	if (row.panel_dns_endpoint) {
		let result=localEndpoint(row.panel_dns_endpoint);
		if (!result) fail('invalid',{resource:'mosdns-custom-endpoint'});
		return result;
	}
	let path = row.configfile, stat = fs.stat(path);
	if (stat?.type != 'file' || stat.size > 1024*1024) fail('invalid',{resource:'mosdns-custom-endpoint'});
	// Only infer an endpoint when all plain udp_server/tcp_server declarations agree.
	// Includes, substitutions and ambiguous listeners require an explicit endpoint.
	let results=[], lines=split(fs.readfile(path) || '', '\n'), isServer=false;
	for (let line in lines) {
		if (match(line,/^\s*-\s+tag:/)) isServer=false;
		if (match(line,/^\s*type:\s*['"]?(udp|tcp)_server['"]?\s*(#.*)?$/)) isServer=true;
		let m = isServer && match(line,/^\s*listen:\s*['"]?([^'"\s]+)['"]?\s*(#.*)?$/);
		if (m) { let e=localEndpoint(m[1]); if (e) push(results,e); }
	}
	if (!length(results) || length(unique(map(results,target)))!=1) fail('invalid',{resource:'mosdns-custom-endpoint'});
	return results[0];
}
function netDevices(c, zone, bus) {
	let nets = [];
	for (let row in configRows(c,'firewall','zone')) if (row.name == zone) {
		for (let dev in words(row.device)) push(nets, dev);
		for (let net in words(row.network)) {
			let dev=bus?.call('network.interface.'+net,'status',{})?.l3_device || c.get('network',net,'device');
			push(nets,dev || 'network:'+net);
		}
	}
	return length(nets) ? nets : ['zone:'+zone];
}
export function desired(provider, c, bus) {
	if (!(provider in providers)) fail('invalid',{resource:'provider'});
	const rows=configRows(c,'dhcp','dnsmasq'), first=filter(rows,enabled)[0]?.['.name'];
	let section = provider=='mosdns' ? configRows(c,provider,'mosdns')[0]:c.get_all(provider,'config');
	if (!section) fail('invalid',{resource:'config',owner:provider});
	let plan={instances:[],ruleInstances:[],upstreams:[],listeners:[],forwards:[],intercept:[],canaries:[],options:{}};
	let selector=section.panel_dns_instance || first || '', use=false, remotes=[];
	if (provider=='mosdns') {
		if (!yes(section.enabled)) return plan;
		let e=section.configfile && section.configfile!='/var/etc/mosdns.json' ? (yes(section.redirect) || yes(section.local_dns_redirect) ? mosCustom(section) : null) : endpoint(section.listen_address || '0.0.0.0',section.listen_port || '5335');
		if (e) push(plan.listeners,e);
		use=yes(section.redirect);
		if (yes(section.local_dns_redirect)) plan.intercept=['*'];
		plan.options={cache:'0',rebind:'0'};
		if (section.configfile && section.configfile!='/var/etc/mosdns.json') remotes=mosForwards(section.configfile);
		else {
			const local=yes(section.custom_local_dns) ? words(section.local_dns) : words(c.get('network','wan','dns'));
			remotes=[...words(section.remote_dns),...local,...words(section.bootstrap_dns)];
		}
	}
	else if (provider=='openclash') {
		if (!yes(section.enable)) return plan;
		push(plan.listeners,endpoint('127.0.0.1',section.dns_port || '7874'));
		const redirect=section.enable_redirect_dns ?? '1';
		use=redirect=='1';
		plan.ruleInstances=scopedInstances(rows,selector);
		// A client-specific access list is not proof of overlapping coverage.
		if (redirect in ['1','2']) plan.intercept=section.lan_ac_mode=='1' || length(words(section.lan_ac_black_ips)) || length(words(section.lan_ac_black_macs)) ? ['acl:openclash'] : ['*'];
		plan.options={cache:'0',localuse:'1'};
		if (yes(section.ipv6_dns)) plan.options.filter_aaaa='0';
		if (yes(section.enable_custom_dns)) for (let dns in configRows(c,provider,'dns_servers')) if (yes(dns.enabled)) {
			let host=dns.ip;
			if (dns.port && ip(host)) host=(index(host,':')<0 ? host : '['+host+']')+':'+dns.port;
			push(remotes,(dns.type || 'udp')+'://'+host);
		}
	}
	else if (provider=='homeproxy') {
		const infra=c.get_all(provider,'infra') || {}, ctrl=c.get_all(provider,'control') || {};
		const mode=section.routing_mode || 'bypass_mainland_china';
		const node=mode=='custom' ? c.get(provider,'routing','default_outbound') : section.main_node;
		if (!node || node=='nil') return plan;
		push(plan.listeners,endpoint('127.0.0.1',infra.dns_port || '5333'));
		use=mode in ['bypass_mainland_china','custom','global'];
		plan.ruleInstances=scopedInstances(rows,selector);
		if ((infra.dns_redirect ?? '1')=='1' && !yes(selector && c.get('dhcp',selector,'dns_redirect'))) {
			plan.intercept=words(ctrl.listen_interfaces); if (!length(plan.intercept)) plan.intercept=['*'];
		}
		remotes=mode=='custom' ? [] : [section.dns_server,section.china_dns_server];
		if (mode=='custom') for (let r in configRows(c,provider,'dns_server')) {
			if (yes(r.enabled)) push(remotes,literalServer(r));
		}
	}
	else {
		selector=section.dnsmasq_config_update ?? '*'; use=!!length(words(selector)) && selector!='-';
		const instances=configRows(c,provider,'https-dns-proxy');
		for (let i,row in instances) {
			push(plan.listeners,endpoint(row.listen_addr || section.listen_addr || '127.0.0.1',row.listen_port || 5053+i));
			for (let s in split(row.bootstrap_dns || '',',')) push(remotes,s);
		}
		if (yes(section.force_dns ?? '1')) {
			if ('53' in words(section.force_dns_port ?? '53 853'))
				for (let zone in words(section.force_dns_src_interface || 'lan')) for (let dev in netDevices(c,zone,bus)) push(plan.intercept,dev);
			if (yes(section.canary_domains_icloud ?? '1')) push(plan.canaries,'mask.icloud.com','mask-h2.icloud.com');
			if (yes(section.canary_domains_mozilla ?? '1')) push(plan.canaries,'use-application-dns.net');
		}
	}
	plan.forwards=unique(filter(map(remotes,bareTarget),v=>!!v));
	if (use) {
		plan.instances=scopedInstances(rows,selector);
		plan.upstreams=unique(map(plan.listeners,target));
		if (!length(plan.upstreams)) fail('invalid',{resource:'dns-upstream'});
	}
	return plan;
};
// Read the literal DNS fields emitted by AdGuard Home's own YAML writer. Its
// UI may also store hostnames or conditional upstreams, which are not proof of
// a cycle. An installed but inactive AdGuard Home cannot occupy these sockets.
export function adguardContact(c,bus) {
	const running=bus?.call('service','list',{name:'adguardhome'})?.adguardhome?.instances;
	if (!some(values(running || {}),r=>r.running)) return null;
	const config=c.get_all('adguardhome','config'), path=config?.config_file || '/etc/adguardhome/adguardhome.yaml';
	const stat=fs.stat(path);
	if (stat?.type!='file' || stat.size>1024*1024) return null;
	let inside=false, field='', port=0, hosts=[], remotes=[];
	for (let line in split(fs.readfile(path) || '','\n')) {
		let section=match(line,/^([a-z_]+):/);
		if (section) { inside=section[1]=='dns'; field=''; continue; }
		if (!inside) continue;
		let key=match(line,/^  ([a-z_]+):\s*(.*)$/);
		if (key) { field=key[1]; if (field=='port') port=+trim(key[2]); continue; }
		const item=match(line,/^\s+-\s+['"]?([^'"\s]+)['"]?\s*(#.*)?$/)?.[1];
		if (!item) continue;
		if (field=='bind_hosts' && ip(item)) push(hosts,item);
		if (field=='upstream_dns') push(remotes,bareTarget(item));
	}
	if (!port || port>65535 || !length(hosts)) return null;
	return {owner:'adguardhome',plan:{instances:[],intercept:[],listeners:map(hosts,h=>endpoint(h,port)),forwards:filter(remotes,r=>!!r)}};
};
function sameScope(a,b) {
	if (a==b) return true;
	if (index(a,'acl:')==0 || index(b,'acl:')==0) return false;
	return a=='*' || b=='*';
}
function dnsmasqListeners(row) {
	let addresses=words(row.listen_address);
	// dnsmasq adds loopback to an interface restriction unless the administrator
	// expressly excludes it. An unconstrained instance binds on all interfaces.
	if (!length(addresses)) addresses=row.interface ? ['127.0.0.1','::1'] : ['0.0.0.0','::'];
	return map(addresses,addr=>endpoint(addr,row.port || '53'));
}
function sameBind(a,b) {
	return a.port==b.port && (a.address==b.address || ((a.address=='0.0.0.0'||b.address=='0.0.0.0') && index(a.address+b.address,':')<0) || ((a.address=='::'||b.address=='::') && index(a.address,':')>=0 && index(b.address,':')>=0));
}
export function verify(provider, plan, contacts, c) {
	for (let i,listener in plan.listeners) for (let j,other in plan.listeners) if (i<j && sameBind(listener,other)) fail('conflict',{owner:provider,resource:'dns-listener',port:listener.port});
	for (let row in configRows(c,'dhcp','dnsmasq')) if (enabled(row)) {
		for (let local in dnsmasqListeners(row)) for (let listener in plan.listeners)
			if (sameBind(local,listener)) fail('conflict',{owner:'dnsmasq',resource:'dns-listener',instance:row['.name'],port:listener.port});
	}
	for (let contact in contacts) {
		if (contact.owner==provider) continue;
		for (let instance in plan.instances) if (instance in contact.plan.instances) fail('conflict',{owner:contact.owner,resource:'dnsmasq-upstream',instance});
		for (let scope in plan.intercept) for (let other in contact.plan.intercept) if (sameScope(scope,other)) fail('conflict',{owner:contact.owner,resource:'dns-redirect',instance:scope});
		for (let listener in plan.listeners) for (let other in contact.plan.listeners) if (sameBind(listener,other)) fail('conflict',{owner:contact.owner,resource:'dns-listener',port:listener.port});
	}
	// Follow only literal, known local endpoints. Hostnames and encrypted policies
	// may have independent bootstrap rules and cannot establish a cycle here.
	let edges={}, proposed=[];
	function add(a,b) { if (!edges[a]) edges[a]=[]; if (!(b in edges[a])) push(edges[a],b); }
	for (let entry in [...contacts,{owner:provider,plan}]) {
		if (entry.owner==provider && entry.plan!=plan) continue;
		for (let l in entry.plan.listeners) {
			if (entry.owner==provider) push(proposed,target(l));
			for (let f in entry.plan.forwards) add(target(l),f);
		}
		for (let id in entry.plan.instances) {
			let row=c.get_all('dhcp',id);
			if (row) for (let bind in dnsmasqListeners(row)) for (let forward in entry.plan.upstreams) add(target(bind),forward);
		}
	}
	let seen={}, visiting={};
	function visit(v) {
		if (visiting[v]) fail('cycle',{owner:provider,resource:'dns-upstream',endpoint:v});
		if (seen[v]) return;
		visiting[v]=true;
		for (let next in edges[v] || []) visit(next);
		delete visiting[v]; seen[v]=true;
	}
	for (let v in proposed) visit(v);
};

export function conditionalServer(value) {
	if (type(value)!='string' || match(value,/[\r\n]/)) fail('invalid',{resource:'dnsmasq-server'});
	if (substr(value,0,1)!='/') return null;
	const parts=split(value,'/'); shift(parts); const dest=pop(parts);
	const domains=filter(parts,d=>d!='#');
	return length(domains) ? '/' + join('/',domains) + '/' + dest : null;
};

function collectRule(table,value) {
	if (!table || type(value)!='string' || substr(value,0,1)!='/') return;
	let names=split(value,'/'); shift(names);
	const dest=pop(names);
	for (let name in names) {
		if (!name || name=='#') continue;
		name=lc(replace(name,/\.$/,''));
		if (!table[name]) table[name]=[];
		if (!(dest in table[name])) push(table[name],dest);
	}
}
// Imported resolver files remain owned by the administrator. Check their DNS
// directives before displacing an upstream; never rewrite an unmanaged file.
function externalSources(row,domains,checkDefault) {
	let checked={}, budget=8*1024*1024;
	let inspect, directives, directory;
	inspect=function(path,depth,required) {
		let st=fs.stat(path);
		if (!st && !required) return;
		if (checked[path]) return;
		if (depth>6 || !st || st.type!='file' || st.size>budget) fail('invalid',{resource:'dnsmasq-external-config',instance:row['.name']});
		checked[path]=true; budget-=st.size;
		let raw=fs.readfile(path);
		if (raw==null) fail('invalid',{resource:'dnsmasq-external-config',instance:row['.name']});
		directives(raw,depth);
	};
	directives=function(raw,depth) {
		for (let line in split(raw,'\n')) {
			let opt=match(trim(line), /^(server|resolv-file|servers-file|conf-file|conf-dir)\s*=\s*(.+)$/);
			if (!opt) continue;
			let v=trim(opt[2]);
			if (opt[1]=='server') { collectRule(domains,v); if (checkDefault && conditionalServer(v)!=v) fail('conflict',{owner:'administrator',resource:'dnsmasq-external-upstream',instance:row['.name']}); }
			else if (opt[1]=='conf-file' || opt[1]=='servers-file') inspect(v,depth+1,true);
			else if (opt[1]=='conf-dir') directory(v,depth+1);
			else if (checkDefault) fail('conflict',{owner:'administrator',resource:'dnsmasq-external-upstream',instance:row['.name']});
		}
	};
	directory=function(setting,depth) {
		let parts=split(setting,','), dir=shift(parts);
		if (!fs.stat(dir)) return;
		for (let name in fs.lsdir(dir) || []) {
			if (match(name,/^\.|^#|~$/)) continue;
			if (length(parts) && some(parts,x=>substr(x,0,1)=='*') && !some(parts,x=>substr(x,0,1)=='*' && substr(name,-length(x)+1)==substr(x,1))) continue;
			if (some(parts,x=>substr(x,0,1)!='*' && substr(name,-length(x))==x)) continue;
			let file=dir+'/'+name;
			if (fs.stat(file)?.type=='file') inspect(file,depth,true);
		}
	};
	const special='/etc/dnsmasq.'+row['.name']+'.conf';
	inspect(fs.stat(special) ? special : '/etc/dnsmasq.conf',0,false);
	if (row.serversfile) inspect(row.serversfile,0,true);
	if (row.extraconftext) directives(replace(row.extraconftext,/\\n/g,'\n'),0);
	directory(row.confdir || '/tmp/dnsmasq.'+row['.name']+'.d',0);
}
export function availableCanaries(row,sites) {
	if (!length(sites)) return [];
	let domains={};
	for (let server in words(row.server)) collectRule(domains,server);
	externalSources(row,domains,false);
	return filter(sites,site=>!domains[site]);
};
export function externalChecks(c,plan) {
	for (let id in plan.instances) externalSources(c.get_all('dhcp',id),null,true);
};
function ruleDirectory(path) {
	let table={}, bytes=0;
	for (let file in fs.glob(path+'/*.conf') || []) {
		const stat=fs.lstat(file);
		if (stat?.type!='file' || (bytes+=stat.size)>12*1024*1024) fail('invalid',{resource:'dns-rules'});
		for (let line in split(fs.readfile(file) || '','\n')) {
			let entry=match(trim(line),/^server=(.*)$/);
			if (!entry) continue;
			if (conditionalServer(entry[1])!=entry[1]) fail('invalid',{resource:'dns-rule-default'});
			collectRule(table,entry[1]);
		}
	}
	return table;
}
export function checkRules(c,id,plan,others) {
	if (!plan.rules) return;
	const proposed=ruleDirectory(plan.rules);
	if (!length(keys(proposed))) return;
	let existing={}, row=c.get_all('dhcp',id);
	for (let value in words(row?.server)) collectRule(existing,value);
	externalSources(row,existing,false);
	function compare(withRules,owner) {
		for (let domain in keys(proposed)) if (withRules[domain] && some(proposed[domain],d=>!(d in withRules[domain])))
			fail('conflict',{owner,resource:'dns-domain-rule',instance:id,domain});
	}
	compare(existing,'administrator');
	for (let owner,other in others) if (other.rules && other.rules!=plan.rules && id in (other.ruleInstances || []))
		compare(ruleDirectory(other.rules),owner);
};
function oldHomeRedirect(row) {
	const dir=split(row.confdir || '/tmp/dnsmasq.'+row['.name']+'.d',',')[0];
	const path=dir+'/dnsmasq-homeproxy.d/redirect-dns.conf', st=fs.lstat(path);
	if (st?.type!='file' || st.size>512) return null;
	let lines=filter(map(split(fs.readfile(path) || '','\n'),s=>trim(s)),s=>!!s);
	return length(lines)==3 && lines[0]=='no-poll' && lines[1]=='no-resolv' &&
		match(lines[2],/^server=127\.0\.0\.1#[0-9]+$/) ? path : null;
}
export function legacy(c) {
	let result=[], rows=configRows(c,'dhcp','dnsmasq');
	const first=rows[0]?.['.name'];
	if (!first) return result;
	function add(owner, instance, ports, backup) {
		let row=c.get_all('dhcp',instance);
		let pointing=some(words(row?.server),s=>s in ports);
		push(result,{owner,instance,pointing,backup});
	}
	if (fs.stat('/etc/mosdns/redirect.lock')) {
		const settings=configRows(c,'mosdns','mosdns')[0] || {}, ports=['127.0.0.1#'+(settings.listen_port || '5335')];
		if (settings.configfile && settings.configfile!='/var/etc/mosdns.json') {
			try { push(ports,'127.0.0.1#'+mosCustom(settings).port); } catch(e) {}
		}
		add('mosdns',first,ports,false);
	}
	for (let row in rows) if (oldHomeRedirect(row)) push(result,{owner:'homeproxy',instance:row['.name'],pointing:true,backup:true});
	if (yes(c.get('openclash','config','redirect_dns'))) add('openclash',first,['127.0.0.1#'+(c.get('openclash','config','dns_port') || '7874')],length(rows)==1 && !!c.get('openclash','config','dnsmasq_server'));
	for (let row in rows) if (row.doh_backup_noresolv!=null || row.doh_backup_server!=null) add('https-dns-proxy',row['.name'],words(row.doh_server),row.doh_backup_server!=null);
	return result;
};

// Older releases wrote upstreams back to /etc/config/dhcp. Only undo a
// positively identified write, with an original list for this very instance.
// A MosDNS redirect.lock contains scalar options but never the server list.
export function releaseLegacy(owner, commit) {
	const c=committed(), raw=fs.readfile('/etc/config/dhcp'); let changed=false, removedDropin=false;
	for (let mark in legacy(c)) {
		if (mark.owner!=owner || !mark.pointing) continue;
		if (!mark.backup) fail('legacy',{owner,instance:mark.instance,resource:'original-dns-upstreams-unavailable'});
		if (!commit) continue;
		const id=mark.instance, row=c.get_all('dhcp',id);
		if (owner=='homeproxy') {
			const path=oldHomeRedirect(row);
			if (path && !fs.unlink(path)) fail('io',{resource:'dns-legacy-restore'});
			if (path) removedDropin=true;
			continue;
		}
		const oc=owner=='openclash' ? c.get_all('openclash','config') : null;
		let installed=oc ? ['127.0.0.1#'+(oc.dns_port || '7874')] : words(row.doh_server);
		let saved=words(oc ? oc.dnsmasq_server : row.doh_backup_server);
		// DoH inserted these canaries beside its owned upstreams. A canary
		// originally supplied by the administrator is still present in saved.
		if (!oc) push(installed,'/mask.icloud.com/','/mask-h2.icloud.com/','/use-application-dns.net/');
		let manual=filter(words(row.server),s=>!(s in installed));
		let servers=filter(saved,s=>!!length(s)), retained={};
		for (let s in servers) retained[s]=(retained[s] || 0)+1;
		for (let s in manual) { if (retained[s]) retained[s]--; else push(servers,s); }
		if (length(servers)) c.set('dhcp',id,'server',servers); else c.delete('dhcp',id,'server');
		function scalar(key,applied,before) {
			if (row[key]!=applied || before==null) return;
			if (before=='-1' || before=='') c.delete('dhcp',id,key); else c.set('dhcp',id,key,before);
		}
		scalar('noresolv','1',oc ? oc.dnsmasq_noresolv : row.doh_backup_noresolv);
		if (oc) {
			scalar('cachesize','0',oc.dnsmasq_cachesize);
			scalar('filter_aaaa','0',oc.dnsmasq_filter_aaaa);
			if (!row.resolvfile && oc.dnsmasq_resolvfile) c.set('dhcp',id,'resolvfile',oc.dnsmasq_resolvfile);
		} else for (let key in ['doh_backup_server','doh_backup_noresolv','doh_server']) c.delete('dhcp',id,key);
		changed=true;
	}
	if (changed) {
		if (fs.readfile('/etc/config/dhcp')!=raw) fail('stale',{resource:'dhcp'});
		if (!c.commit('dhcp')) fail('io',{resource:'dns-legacy-restore'});
	}
	return changed || removedDropin;
};
