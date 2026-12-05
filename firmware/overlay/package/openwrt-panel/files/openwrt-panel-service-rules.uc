'use strict';

// Only resources which an adapter can identify are described here. Socket and
// route observations are added separately, so an unrecognised daemon still counts.
export const units = {
	'samba4':'samba', ksmbd:'ksmbd', mosdns:'mosdns', 'https-dns-proxy':'https-dns-proxy',
	openclash:'openclash', homeproxy:'homeproxy', adguardhome:'adguardhome', dockerd:'docker',
	sqm:'sqm', qosify:'qosify', turboacc:'turboacc', miniupnpd:'upnp', lucky:'lucky',
	frpc:'frp/frpc', frps:'frp/frps', 'hd-idle':'hd-idle', cloudflared:'cloudflared',
	watchcat:'watchcat', 'internet-detector':'internet-detector', zerotier:'zerotier',
	tailscale:'tailscale', mwan3:'mwan3', lldpd:'lldpd', netifyd:'netifyd', banip:'banip',
	ddns:'ddns', ttyd:'ttyd', 'sing-box':'homeproxy', netserver:'flent',wsdd2:'ksmbd','avahi-daemon':'startup/init',dnsmasq:'dns/forward',odhcpd:'dhcp',firewall:'firewall',network:'interfaces',uhttpd:'admin/http'
};
export const taskPrograms = {tcpdump:'tcpdump',iperf3:'iperf3',flent:'flent',wakeonlan:'wakeonlan',p0f:'p0f',suricata:'suricata',wireguard:'wg'};
export const packages = ['samba4','ksmbd','mosdns','https-dns-proxy','openclash','homeproxy','adguardhome','dockerd',
	'sqm','qosify','turboacc','upnpd','lucky','frpc','frps','hd-idle','cloudflared','watchcat','internet-detector',
	'zerotier','tailscale','mwan3','lldpd','netifyd','banip','ddns','ttyd','firewall','dhcp','network','uhttpd','dropbear'];
export const operationOwners = {
	'iperf-server':'iperf3', 'sqm-start':'sqm', 'qos-reload':'qosify', 'qos-check_devices':'qosify',
	'qos-add':'qosify', 'lucky-port':'lucky', 'frpc-reload':'frpc', 'ts-login':'tailscale', 'ts-up':'tailscale',
	'ts-set':'tailscale', 'ts-switch':'tailscale', 'ts-serve':'tailscale', 'ts-funnel':'tailscale',
	'zt-join':'zerotier', 'zt-set':'zerotier', 'mwan-ifup':'mwan3', 'suri-nfq':'suricata'
};
export const present = v => v in ['1',1,true,'on','true','yes'];
export function list(v) { return type(v)=='array' ? v : (v == null || v=='' ? [] : split(''+v, /[[:space:],]+/)); };
export function rows(configs,name,kind) {
	return filter(values(configs[name] || {}), r => !kind || r['.type']==kind);
};
function named(cfg,id) { return cfg?.[id] || {}; }
export function normalizedAddress(value) {
	if (!value || value=='*') return '*';
	let s=replace(''+value,/^\[|\]$/g,''); s=split(s,'%')[0];
	const bytes=iptoarr(s);
	if (!bytes) return s;
	if (length(bytes)==16 && !length(filter(slice(bytes,0,10),n=>n!=0)) && bytes[10]==255 && bytes[11]==255)
		return arrtoip(slice(bytes,12));
	return arrtoip(bytes);
};
export function addressOverlap(a,b,dual) {
	if (a==b || a=='*' || b=='*') return true;
	if ((index(a,'/')>=0 || index(b,'/')>=0) && prefixOverlap(a,b)) return true;
	const v6a=index(a,':')>=0, v6b=index(b,':')>=0;
	if (v6a!=v6b) return dual && (a=='::' || b=='::');
	return a=='0.0.0.0' || b=='0.0.0.0' || a=='::' || b=='::';
};
function cidr(value) {
	const parts=split(''+value,'/');
	const addr=iptoarr(parts[0]); if (!addr || length(parts)>2) return null;
	const bits=length(addr)*8, width=parts[1]==null ? bits : int(parts[1]);
	if (parts[1]!=null && !match(parts[1],/^[0-9]+$/) || width<0 || width>bits) return null;
	return {addr,width};
}
export function prefixOverlap(a,b) {
	const x=cidr(a),y=cidr(b);
	if (!x || !y || length(x.addr)!=length(y.addr)) return false;
	const bits=min(x.width,y.width);
	for (let i=0;i<bits;i+=8) {
		const mask=(255<<(8-min(8,bits-i))) & 255;
		if ((x.addr[int(i/8)] & mask)!=(y.addr[int(i/8)] & mask)) return false;
	}
	return true;
};
function scoped(a,b) {
	if (type(a)=='array') {for (let v in a) if (scoped(v,b)) return true;return false;}
	if (type(b)=='array') {for (let v in b) if (scoped(a,v)) return true;return false;}
	return a==b || a=='*' || b=='*' || (cidr(a) && cidr(b) && prefixOverlap(a,b));
}
function addPort(out,owner,address,port,protocol,scope,kind,target,extra) {
	const m=match(''+(port??''),/^(\d{1,5})([-:](\d{1,5}))?$/);
	if (!m) return;
	const lo=int(m[1]), hi=int(m[3] || m[1]);
	if (!lo || hi<lo || hi>65535) return;
	for (let proto in list(protocol=='all' || protocol=='tcpudp' ? 'tcp udp' : protocol||'tcp')) {
		if (!(proto in ['tcp','udp'])) continue;
		push(out,{owner,kind:kind||'listen',addr:normalizedAddress(address),lo,hi,proto,scope:scope||'*',target,...(extra||{})});
	}
}
export function listen(out,owner,address,port,proto,extra) { addPort(out,owner,address,port,proto,'*','listen',null,extra); };
export function forward(out,owner,addr,port,proto,scope,target,extra) { addPort(out,owner,addr,port,proto,scope,'forward',target,extra); };
function add(out,owner,kind,scope,detail) { push(out,{owner,kind,scope:scope||'*',detail:detail||''}); }
function ifaceAddresses(out,owner,networks,port,proto,ctx) {
	for (let net in networks) {
		const ips=ctx.addresses?.[net] || [];
		if (length(ips)) for (let ip in ips) addPort(out,owner,ip,port,proto,net,'listen');
		else addPort(out,owner,'*',port,proto,net,'listen');
	}
}
export function claims(c,ctx) {
	let out=[];
	function groups(name,kind) { return rows(c,name,kind); }
	for (let unit in ['samba4','ksmbd']) {
		const row=groups(unit)[0];
		if (row) {
			const nets=list(row.interface || 'lan');
			ifaceAddresses(out,unit,nets,445,'tcp',ctx);
			if (unit=='samba4' && !present(row.disable_netbios)) {
				ifaceAddresses(out,unit,nets,139,'tcp',ctx);
				ifaceAddresses(out,unit,nets,'137-138','udp',ctx);
			}
		}
	}
	for (let r in groups('uhttpd','uhttpd')) for (let v in [...list(r.listen_http),...list(r.listen_https)]) {
		const m=match(v,/^(\[([^]]+)\]|([^:]+)):(\d+)$/);
		if (m) listen(out,'uhttpd',m[2]||m[3],m[4],'tcp');
	}
	for (let r in groups('dropbear','dropbear')) {
		if (r.enable!=null && !present(r.enable)) continue;
		if (r.Interface) ifaceAddresses(out,'dropbear',list(r.Interface),r.Port || 22,'tcp',ctx);
		else listen(out,'dropbear','*',r.Port || 22,'tcp');
	}
	for (let r in groups('dhcp','dnsmasq')) if (!present(r.disabled) && r.port!='0') {
		let ips=list(r.listen_address);
		if (length(ips)) for (let ip in ips) listen(out,'dnsmasq',ip,r.port || 53,'udp tcp');
		else if (length(list(r.interface))) ifaceAddresses(out,'dnsmasq',list(r.interface),r.port || 53,'udp tcp',ctx);
		else listen(out,'dnsmasq','*',r.port || 53,'udp tcp');
	}
	const mos=named(c.mosdns,'config'), doh=named(c['https-dns-proxy'],'config');
	if (length(keys(mos))) {
		if (!mos.configfile || mos.configfile=='/var/etc/mosdns.json') {
			listen(out,'mosdns',mos.listen_address || '0.0.0.0',mos.listen_port || 5335,'udp tcp');
			if (present(mos.stats_collector)) listen(out,'mosdns','127.0.0.1',mos.listen_port_api || 9091,'tcp');
		} else add(out,'mosdns','unknown','custom DNS');
	}
	if (length(groups('https-dns-proxy','https-dns-proxy'))) {
		let i=0;
		for (let r in groups('https-dns-proxy','https-dns-proxy')) {
			listen(out,'https-dns-proxy',r.listen_addr || doh.listen_addr || '127.0.0.1',r.listen_port||5053+i,'udp'); i++;
		}
	}
	const oc=named(c.openclash,'config'), hp=named(c.homeproxy,'config'), infra=named(c.homeproxy,'infra');
	if (length(keys(oc)) && present(oc.enable)) {
		const included=list(oc.lan_ac_white_ips), macs=list(oc.lan_ac_white_macs);
		if (oc.lan_ac_mode=='1' && length(included) && !length(macs)) {
			for (let ip in included) add(out,'openclash','proxy',ip,'selected');
		} else if (oc.lan_ac_mode!='1' || length(included) || length(macs)) {
			const filtered=oc.lan_ac_mode=='1'||length(list(oc.lan_ac_black_ips))||length(list(oc.lan_ac_black_macs));
			add(out,'openclash','proxy','*',filtered?'filtered':'all');
		}
		for (let k in ['proxy_port','tproxy_port','mixed_port','socks_port','http_port','cn_port','dns_port'])
			if (oc[k]) listen(out,'openclash','*',oc[k],k=='dns_port' || k=='tproxy_port' ? 'udp tcp':'tcp');
		add(out,'openclash','policy','*','proxy');
	}
	if (hp.main_node && hp.main_node!='nil' || hp.routing_mode=='custom') {
		const ctl=named(c.homeproxy,'control');
		const includes=[...list(ctl.lan_proxy_ipv4_ips),...list(ctl.lan_proxy_ipv6_ips)];
		if (ctl.lan_proxy_mode=='listed_only' && !length(list(ctl.lan_proxy_mac_addrs))) {
			for (let ip in includes) add(out,'homeproxy','proxy',ip,'selected');
		} else for (let sc in list(ctl.listen_interfaces || '*')) add(out,'homeproxy','proxy',ctx.devices?.[sc]||sc,(ctl.lan_proxy_mode||'disabled')=='disabled'?'all':'filtered');
		if (infra.dns_port) listen(out,'homeproxy','127.0.0.1',infra.dns_port,'udp tcp');
		// Only ports the administrator wrote down. Package defaults stay with
		// the socket observation after the first start.
		for (let k in ['mixed_port','redirect_port','tproxy_port'])
			if (infra[k]) listen(out,'homeproxy','*',infra[k],k=='redirect_port'?'tcp':'udp tcp');
		add(out,'homeproxy','policy','*','proxy');
	}
	// mwan3 and a transparent proxy both mark packets and add policy rules.
	if (length(filter(groups('mwan3','interface'),r=>present(r.enabled)))) add(out,'mwan3','policy','*','multiwan');
	for (let r in groups('homeproxy','server')) if (r['.name']!='server' && present(r.enabled)) listen(out,'homeproxy',r.listen,r.port,'tcp');
	for (let r in groups('sqm','queue')) if (present(r.enabled)) {
		if (int(r.upload)>0) add(out,'sqm','queue',ctx.devices?.[r.interface]||r.interface,'egress');
		if (int(r.download)>0) add(out,'sqm','queue',ctx.devices?.[r.interface]||r.interface,'ingress');
	}
	for (let r in groups('qosify')) if (r['.type'] in ['interface','device'] && !present(r.disabled)) {
		const dev=ctx.devices?.[r.name]||r.name||r['.name'];
		for (let dir in ['ingress','egress']) if (r[dir]==null || present(r[dir])) add(out,'qosify','queue',dev,dir);
	}
	const fw=groups('firewall','defaults')[0];
	if (fw && (int(fw.flow_offloading)>0 || present(fw.flow_offloading_hw))) add(out,'firewall','offload','*');
	for (let r in groups('firewall','redirect')) if (r.enabled!='0' && (!r.target || uc(r.target)=='DNAT')) {
		forward(out,'firewall',r.src_dip,r.src_dport,r.proto || 'tcp udp',r.src || '*',
			(r.dest_ip||'router')+':'+(r.dest_port||r.src_dport),{section:r['.name'],remote:r.src_ip||'*'});
	}
	const upnp=named(c.upnpd,'config');
	if (present(upnp.enabled)) ifaceAddresses(out,'miniupnpd',list(upnp.internal_iface||'lan'),upnp.port||5000,'tcp',ctx);
	for (let r in groups('zerotier','zerotier')) if (r.port!='0') listen(out,'zerotier','*',r.port||9993,'udp');
	for (let r in groups('tailscale')) if (r.port) listen(out,'tailscale','*',r.port,'udp');
	const frps=named(c.frps,'common'), frpc=named(c.frpc,'common');
	for (let key in ['bind_port','bind_udp_port','kcp_bind_port','quic_bind_port','vhost_http_port','vhost_https_port','dashboard_port']) {
		if (frps[key]) listen(out,'frps',key=='dashboard_port'?frps.dashboard_addr:frps.bind_addr,frps[key],
			key in ['bind_udp_port','kcp_bind_port','quic_bind_port']?'udp':'tcp');
	}
	if (frpc.admin_port) listen(out,'frpc',frpc.admin_addr||'127.0.0.1',frpc.admin_port,'tcp');
	for (let r in groups('ttyd','ttyd')) if (r.enable!='0') {
		if (r.interface) ifaceAddresses(out,'ttyd',list(r.interface),r.port||7681,'tcp',ctx);
		else listen(out,'ttyd','*',r.port||7681,'tcp');
	}
	const d=named(c.dockerd,'globals');
	if (length(keys(d))) {
		if (d.alt_config_file) add(out,'dockerd','unknown','Docker daemon configuration');
		else add(out,'dockerd','route',d.bip || '172.17.0.1/16','bridge');
	}
	for (let r in groups('network','interface')) {
		const id=r['.name'],owner=r.proto=='wireguard'?'wireguard': 'network';
		for (let ip in [...list(r.ipaddr),...list(r.ip6addr)]) {
			if (index(ip,'/')<0 && r.netmask && iptoarr(r.netmask)) {
				let bits=0;
				for (let byte in iptoarr(r.netmask)) for (let shift=0;shift<8;shift++) bits+=(byte>>shift)&1;
				ip+='/'+bits;
			}
			if (cidr(ip)) push(out,{owner,kind:'route',scope:ip,detail:id,section:id,auto:r.auto!='0'});
		}
		if (r.proto=='wireguard') {
			if (r.listen_port) listen(out,'wireguard','*',r.listen_port,'udp',{section:id,auto:r.auto!='0'});
			for (let p in groups('network','wireguard_'+id)) if (present(p.route_allowed_ips))
				for (let ip in list(p.allowed_ips)) if (cidr(ip)) push(out,{owner:'wireguard',kind:'route',scope:ip,detail:id,section:id,auto:r.auto!='0'});
		}
	}
	for (let type in ['route','route6']) for (let r in groups('network',type))
		if (r.target && !present(r.disabled)) add(out,'network','route',r.target,r.interface);
	for (let r in groups('watchcat','watchcat')) {
		if ((r.mode||'ping_reboot') in ['restart_iface','ping_reboot','periodic_reboot']) add(out,'watchcat','recovery',r.interface || '*',r.mode=='restart_iface'?'link':'reboot');
	}
	for (let r in groups('internet-detector','instance')) if (present(r.enabled)) {
		if (present(r.mod_reboot_enabled)) add(out,'internet-detector','recovery',r.iface||'*','reboot');
		if (present(r.mod_network_restart_enabled)||present(r.mod_modem_restart_enabled)) add(out,'internet-detector','recovery',r.iface||'*','link');
	}
	for (let r in groups('ddns','service')) if (present(r.enabled)) {
		const name=lc(replace(r.domain||r.lookup_host||'',/\.$/,''));
		if (match(name,/^[a-z0-9_.-]+$/)) add(out,'ddns','ddns',name,present(r.use_ipv6)?'AAAA':'A');
	}
	for (let r in groups('hd-idle')) if (present(r.enabled) && r.disk) add(out,'hd-idle','disk',r.disk,r['.name']);
	return out;
};

export function resourceLabel(r) {
	if (r.kind in ['listen','forward'])
		return uc(r.proto)+' '+(r.addr=='*' ? '*' : index(r.addr,':')>=0?'['+r.addr+']':r.addr)+':'+r.lo+
			(r.lo==r.hi ? '' : '-'+r.hi)+(r.scope && r.scope!='*'?' ('+r.scope+')':'');
	return r.scope+(r.detail ? ' · '+r.detail : '');
};
export function issue(level,code,r,other) {
	const owner=other?.owner||r.owner;
	return {level,code,owner,resource:resourceLabel(r),page:units[owner] ||
		({network:'interfaces',firewall:'firewall/forwards',dnsmasq:'dns/forward',uhttpd:'admin/http',
		  dropbear:'admin/ssh',wireguard:'wireguard',docker:'docker-containers',iperf3:'iperf3',suricata:'suricata'})[owner] ||
		(index(owner,'docker:')==0?'docker-containers':'startup/init')};
};
function pair(a,b,ctx) {
	if (a.kind=='offload' && b.kind=='queue' || a.kind=='queue' && b.kind=='offload') return issue('warn','offload',a.kind=='queue'?a:b,b);
	// Offloaded flows skip the hooks a transparent proxy or an inspection
	// queue relies on. Whether that matters depends on the mode in use.
	for (let other in ['proxy','nfqueue'])
		if (a.kind=='offload' && b.kind==other || a.kind==other && b.kind=='offload')
			return issue('warn',other=='proxy'?'offload_proxy':'offload_inspect',a.kind==other?a:b,b);
	if (a.kind in ['listen','forward'] && b.kind in ['listen','forward']) {
		if (a.proto!=b.proto || a.hi<b.lo || b.hi<a.lo || !addressOverlap(a.addr,b.addr,ctx.dual && !a.v6only && !b.v6only) ||
		    !scoped(a.scope,b.scope) || !scoped(a.remote||'*',b.remote||'*')) return null;
		if (a.kind!=b.kind) {
			const socket=a.kind=='listen'?a:b;
			if (socket.addr=='::1' || index(socket.addr,'127.')==0) return null;
			return issue('warn','port_forward',a,b);
		}
		if (a.kind=='forward' && a.target==b.target) return null;
		const smb=(a.owner=='samba4' && b.owner=='ksmbd') || (a.owner=='ksmbd' && b.owner=='samba4');
		return issue('block',smb?'smb_port':a.kind=='forward'?'port_forward':'listen_port',a,b);
	}
	if (a.kind!=b.kind) return null;
	if (a.kind=='route') return prefixOverlap(a.scope,b.scope) ? issue('warn','route_overlap',a,b) : null;
	if (a.kind=='proxy' && !scoped(a.scope,b.scope)) {
		// A client prefix and an ingress device use different selectors.
		// Their overlap is uncertain unless both are concrete IP prefixes.
		return !!cidr(a.scope)!=!!cidr(b.scope) ? issue('warn','proxy_scope',a,b) : null;
	}
	if (!scoped(a.scope,b.scope)) return null;
	switch(a.kind) {
	case 'intercept': return issue('block','dns_owner',a,b);
	case 'dns': return issue('block','dns_owner',a,b);
	case 'proxy': return issue(a.detail!='filtered' && b.detail!='filtered'?'block':'warn','proxy_scope',a,b);
	case 'queue': return a.detail==b.detail ? issue('block','qdisc',a,b) : null;
	case 'policy': return a.detail!=b.detail ? issue('warn','policy_route',a,b) : null;
	case 'recovery': return a.detail==b.detail ? issue('warn','recovery_action',a,b) : null;
	case 'ddns': return a.detail==b.detail ? issue('warn','ddns_record',a,b) : null;
	case 'disk': return issue('warn','disk_timer',a,b);
	case 'nfqueue': return issue('block','nfqueue',a,b);
	case 'dhcp': return issue('block','dns_owner',a,b);
	}
	return null;
}
export function uniqueIssues(items) {
	let seen={}, out=[];
	for (let item in items) if (item) {
		const key=sprintf('%J',[item.level,item.code,item.owner,item.resource]);
		if (!seen[key]) { seen[key]=true; push(out,item); }
	}
	return sort(out,(a,b)=>sprintf('%J',a)<sprintf('%J',b)?-1:1);
};
export function compare(wanted,taken,ctx) {
	let out=[];
	for (let a in wanted) {
		if (a.kind=='unknown') { push(out,issue('warn','unknown_config',a)); continue; }
		for (let b in taken) {
			const finding=pair(a,b,ctx);
			if (finding) push(out,finding);
		}
	}
	// Two settings inside the same edited package can also collide. E.g. a
	// second DoH resolver or a second WAN port forward in the same form.
	for (let i=0;i<length(wanted);i++)
		for (let j=i+1;j<length(wanted);j++) {
			const a=wanted[i],b=wanted[j];
			if (a.owner!=b.owner || !(a.kind in ['listen','forward','ddns','disk','queue']) || a.kind!=b.kind) continue;
			const finding=pair(a,b,ctx);
			if (finding) push(out,finding);
		}
	return uniqueIssues(out);
};
export function equivalent(a,b) { return sprintf('%J',a)==sprintf('%J',b); };
export function changesOnly(next,old) {
	const existing={};
	for (let i in old) existing[sprintf('%J',i)]=true;
	return filter(next,i=>!existing[sprintf('%J',i)]);
};
