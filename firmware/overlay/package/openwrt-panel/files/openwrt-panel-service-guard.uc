'use strict';
import * as fs from 'fs';
import {connect} from 'ubus';
import {sha256} from 'digest';
import {randomToken,privateDirectory,iso} from './openwrt-panel-history-store.uc';
import {units,taskPrograms,rows} from './openwrt-panel-service-rules.uc';
import {command,committed,environment,statusOf} from './openwrt-panel-service-state.uc';
import {recognized,plan,digest,configName,currentIssues} from './openwrt-panel-service-plan.uc';

const volatileDir='/tmp/openwrt-panel-guards', durable='/etc/panel/services', journal=durable+'/switch.json';
export const events=durable+'/events';
const boot=()=>trim(fs.readfile('/proc/sys/kernel/random/boot_id')||'');
const now=()=>int(split(fs.readfile('/proc/uptime')||'0','.')[0]);
function dirs() {privateDirectory(volatileDir);privateDirectory('/etc/panel');privateDirectory(durable);privateDirectory(events);}
function write(path,value) {
	const tmp=path+'.tmp', data=sprintf('%J',value);
	const f=fs.open(tmp,'we',0600);
	if (!f || f.write(data)!=length(data) || !f.flush() || !f.close() || !fs.rename(tmp,path)) {fs.unlink(tmp);die('io');}
}
function read(path) {return fs.stat(path) ? json(fs.readfile(path)) : null;}
export function withLock(fn,wait) {
	if (!fs.stat('/var/lock')) fs.mkdir('/var/lock',0755);
	const f=fs.open('/var/lock/openwrt-panel-services.lock','ae',0600);
	if (!f || !f.lock(wait?'x':'nx')) die('busy');
	let result;try {dirs(); result=fn();} catch(e) {f.close();die(e.message);}
	f.close();return result;
};
function access(b,sid,scope,obj,fn) {
	return !!b.call('session','access',{ubus_rpc_session:sid,scope,object:obj,function:fn})?.access;
}
export function identity(b,sid,object,method) {
	if (!b || !match(sid||'',/^[0-9a-f]{32}$/) || sid=='00000000000000000000000000000000') die('denied');
	const user=b.call('session','get',{ubus_rpc_session:sid})?.values?.username;
	if (!user || !access(b,sid,'ubus',object,method)) die('denied');
	return user;
};
function helperArgs(r) {
	if (r.service=='docker') return ['/usr/libexec/openwrt-panel-docker',r.action,...(r.args||[])];
	if (r.service=='operation') return ['/usr/libexec/openwrt-panel-ops','run',r.id,b64enc(sprintf('%J',r.values))];
	if (r.service=='frp') return ['/usr/libexec/openwrt-panel-frp-config',r.id,r.action];
	return null;
}
function authority(r,b,sid,peers) {
	if (r.service=='wireguard') {
		if (!match(r.id||'',/^[a-zA-Z0-9_]{1,63}$/) || !access(b,sid,'ubus','network.interface.'+r.id,r.action)) die('denied');
	} else if (exists(units,r.service)) {
		if (!access(b,sid,'ubus','rc','init')) die('denied');
		for(let n in peers||[]) if (!access(b,sid,'uci',configName(n),'write')) die('denied');
	} else if (r.service=='uci') {
		if (!access(b,sid,'ubus','uci','apply')) die('denied');
		const change=b.call('uci','changes',{ubus_rpc_session:sid});if (!change || b.error(true)) die('denied');
		for(let n in keys(change.changes||{})) if (!access(b,sid,'uci',n,'write')) die('denied');
	} else if (r.service=='history') {
		if (!access(b,sid,'ubus','panel.history','restore')) die('denied');
	} else {
		const args=r.service=='frp'?['/usr/libexec/openwrt-panel-ops','run',r.id+'-'+r.action,'e30=']:helperArgs(r);
		if (!args || !access(b,sid,'ubus','file','exec') || !access(b,sid,'file',join(' ',args),'exec')) die('denied');
	}
}
function cleanTokens() {
	let files=fs.glob(volatileDir+'/*.json')||[];
	for(let f in files) if ((read(f)?.expires||0)<now()) fs.unlink(f);
	if (length(fs.glob(volatileDir+'/*.json')||[])>=256) die('busy');
}
export function preview(r,b,sid) {
	if (!recognized(r)) return {managed:false,issues:[]};
	if (length(sprintf('%J',r))>65000) die('invalid');
	authority(r,b,sid,[]);
	const p=plan(r,b,sid);
	authority(r,b,sid,p.peers);
	dirs();cleanTokens();
	const token=randomToken();
	write(volatileDir+'/'+token+'.json',{owner:sha256(sid),request:digest(r),stamp:p.stamp,expires:now()+120});
	return {managed:true,issues:p.issues,token};
};
function state(n,b) {
	const c=committed();return statusOf(n,c,environment(c,b,false,n));
}
export function status(n,b) {
	if (!exists(units,n) && !exists(taskPrograms,n)) return {managed:false,issues:[]};
	const c=committed(),ctx=environment(c,b,true),s=ctx.states[n],j=read(journal);
	s.issues=currentIssues(n,c,ctx,b);
	if (j && (j.target==n || n in j.peers)) push(s.issues,{level:'warn',code:'device_changed',owner:n,resource:j.phase,page:'changes'});
	return s;
};
function event(j,outcome) {
	const pending=fs.glob(events+'/*.json')||[];
	if(length(pending)>=200) fs.unlink(sort(pending)[0]);
	write(events+'/'+j.id+'.json',{transaction:j.id,time:j.time,object:j.target,action:j.action,peers:j.peers,user:j.user,outcome});
}
function unitAction(name,action,verifyDns) {
	const args=['/etc/init.d/'+name,action];
	if (verifyDns) return command(['/usr/bin/env','OPENWRT_PANEL_DNS_VERIFY_SWITCH='+name,...args],true).code==0;
	return command(args,true).code==0;
}
export function outcome(token,sid) {
	if (!match(token||'',/^[0-9a-f]{32}$/)) die('invalid');
	const proof=read(volatileDir+'/'+token+'.json');
	if (!proof || proof.expires<now()) die('stale');
	if (proof.owner!=sha256(sid)) die('denied');
	return proof.done || {pending:true};
};
function publishSwitch(j,result) {
	if (!match(j.proof||'',/^[0-9a-f]{32}$/)) return;
	const path=volatileDir+'/'+j.proof+'.json', proof=read(path);
	if (proof && proof.used && !proof.done) {proof.done=result;write(path,proof);}
}
function observed(name,bootOnly,b,includeStarting) {
	const s=state(name,b);
	return bootOnly?!!s.enabled:!!(s.running || s.waitingForDevice || includeStarting && s.starting);
}
function waitFor(name,expected,bootOnly,b,replacing) {
	// A new daemon can exit just after procd first reports its PID. Keep the
	// rollback journal open through a two-second observation of a replacement.
	const required=replacing && !bootOnly ? 13 : 2;
	let seen=0;
	for(let i=0;i<(bootOnly?1:18);i++) {
		if (observed(name,bootOnly,b,!expected)==expected) {
			if (bootOnly || ++seen==required) return true;
		} else seen=0;
		sleep(180);
	}
	return false;
}
function rollback(j,b) {
	const sameBoot=j.boot==boot(), bootOnly=j.action=='enable';
	let complete=true;
	for(let i=length(j.steps)-1;i>=0;i--) {
		const step=j.steps[i];
		if (!bootOnly && !sameBoot) continue;
		const current=observed(step.name,bootOnly,b);
		if (current==step.before) {
			// A failed start can leave a procd respawn or a manual-start intent.
			if (!bootOnly && !current && step.after && fs.stat('/var/run/openwrt-panel-services/'+step.name) && !unitAction(step.name,'stop')) complete=false;
			continue;
		}
		if (current!=step.after || digest(committed()[configName(step.name)])!=step.config) {complete=false;continue;}
		const inverse=bootOnly?(step.before?'enable':'disable'):(step.before?'start':'stop');
		if (!unitAction(step.name,inverse) || !waitFor(step.name,step.before,bootOnly,b)) complete=false;
	}
	j.phase=complete?'rolledBack':'partial';write(journal,j);event(j,j.phase);
	publishSwitch(j,{error:complete?'failed':'rollback_partial'});
	if (complete) fs.unlink(journal);
	return complete;
}
export function recover(b,id) {
	const j=read(journal);if (!j || id && j.id!=id) return true;
	if (j.phase=='applied' || j.phase=='rolledBack') {
		publishSwitch(j,j.phase=='applied'?{ok:true,switched:j.peers}:{error:'failed'});
		event(j,j.phase);fs.unlink(journal);return true;
	}
	if (j.phase=='partial') {
		if (j.action=='enable' || j.boot==boot()) {
			for (let step in j.steps) if (observed(step.name,j.action=='enable',b)!=step.before) return false;
		}
		event(j,'rolledBack');fs.unlink(journal);return true;
	}
	return rollback(j,b);
};
function switchServices(r,p,b,user) {
	if (!recover(b)) return {error:'rollback_partial'};
	const onlyBoot=r.action=='enable', j={id:randomToken(),time:iso(time()),user,target:r.service,action:r.action,
		peers:p.peers,boot:boot(),steps:[],phase:'switching',proof:p.token};
	// Wait for this transaction to release its lock. If rpcd dies mid-switch
	// the observer restores the recorded peer even with no HTTP client or reboot.
	if (system('/usr/libexec/openwrt-panel-service-check watch '+j.id+' </dev/null >/dev/null 2>&1 &')!=0) die('failed');
	write(journal,j);
	let ok=true;
	for(let n in [...p.peers,r.service]) {
		const target=n==r.service, before=observed(n,onlyBoot,b);
		if (target) {
			// After releasing the confirmed owners, inspect the real resource
			// again. In particular, kernel sockets do not expose a process fd.
			const renewed=plan(r,b,null);
			if (length(filter(renewed.issues,i=>i.level!='warn' ||
			    !length(filter(p.issues,a=>a.code==i.code && a.owner==i.owner && a.resource==i.resource))))) {ok=false;break;}
		}
		if (target==before && (!target || r.action!='restart')) continue;
		push(j.steps,{name:n,before,after:target,config:digest(committed()[configName(n)])});
		write(journal,j);
		if (!unitAction(n,target?r.action:onlyBoot?'disable':'stop',target && !onlyBoot) || !waitFor(n,target,onlyBoot,b,target)) {ok=false;break;}
	}
	if (!ok) return {error:rollback(j,b)?'failed':'rollback_partial'};
	const result={ok:true,switched:p.peers};
	j.phase='applied';write(journal,j);event(j,'applied');publishSwitch(j,result);fs.unlink(journal);
	return result;
}
function run(r,p,b,sid,user) {
	if (r.service=='wireguard') {
		const object='network.interface.'+r.id, up=r.action=='up';
		b.call(object,r.action,{ubus_rpc_session:sid});
		const code=b.error(true);
		if (code) return {error:'failed',code};
		let status;
		for (let i=0;i<18;i++) {
			status=b.call(object,'status',{});
			if (b.error(true)) return {error:'failed'};
			if (!status.pending && status.up===up) return {ok:true};
			sleep(180);
		}
		return {error:up && status.pending?'interface_pending':'failed'};
	}
	if (exists(units,r.service)) {
		if (length(p.peers)) return switchServices(r,p,b,user);
		const accepted=unitAction(r.service,r.action);
		let ok=accepted;
		if (ok && r.action in ['enable','disable']) ok=waitFor(r.service,r.action=='enable',true,b);
		if (ok && r.action in ['start','restart','stop'] && !(r.service in ['firewall','network','odhcpd'])) ok=waitFor(r.service,r.action!='stop',false,b);
		if (accepted && !ok && r.service=='dockerd' && r.action in ['start','restart']) {
			// The engine may become ready between the last poll and this read.
			const latest=state(r.service,b);
			if (latest.starting) return {error:'starting'};
			ok=latest.running;
		}
		if (!ok && r.action=='start' && !p.wasRunning) unitAction(r.service,'stop');
		event({id:randomToken(),time:iso(time()),user,target:r.service,action:r.action,peers:[]},ok?'applied':'failed');
		return ok?{ok:true}:{error:'failed'};
	}
	if (r.service=='uci') {
		b.call('uci','apply',{ubus_rpc_session:sid,rollback:true,timeout:90});
		const code=b.error(true);return code?{error:'failed',code}:{ok:true};
	}
	if (r.service=='history') die('invalid');
	const result=command(helperArgs(r),true);
	return result.code?{error:'failed'}:{ok:true,output:substr(result.output||'',0,32768)};
}
// The caller owns the service lock across check and effect. A missing proof
// may only pass a clean legacy history/apply or an authenticated native bridge.
export function execute(r,token,choice,b,sid,user,callback) {
	if (!recognized(r)) die('invalid');
	authority(r,b,sid,[]);
	let file,proof;
	if (token) {
		if (!match(token,/^[0-9a-f]{32}$/)) die('invalid');
		file=volatileDir+'/'+token+'.json';proof=read(file);
		if (!proof || proof.expires<now()) die('stale');
		if (proof.owner!=sha256(sid) || proof.request!=digest(r)) die('denied');
		if (proof.done) return proof.done;
		if (proof.used) die('stale');
	} else if (!callback) die('denied');
	const p=plan(r,b,sid);authority(r,b,sid,p.peers);
	if (proof && proof.stamp!=p.stamp) return {error:'stale',issues:p.issues};
	// The native bridge has no dialog to confirm in. Advisory findings pass,
	// as they would after "continue" here. Anything stronger is refused.
	for (let i in p.issues) if (i.level=='block' || (proof ? i.level=='switch' && choice!='switch' || !(choice in ['switch','proceed']) : i.level!='warn'))
		return {error:'conflict',issues:filter(p.issues,x=>proof || x.level!='warn')};
	const interrupted=read(journal);
	if (interrupted && !recover(b) && !(r.action in ['stop','disable']) &&
	    (r.service==interrupted.target || r.service in interrupted.peers || length(p.peers))) return {error:'rollback_partial'};
	if (proof) {proof.used=true;write(file,proof);}
	p.token=token;
	p.wasRunning=exists(units,r.service) && observed(r.service,false,b);
	const result=callback?callback():run(r,p,b,sid,user);
	if (proof) {proof.done=result;write(file,proof);}
	return result;
};
export function direct(r,b) {
	if (!recognized(r)) return true;
	const p=plan(r,b,null);
	for(let i in p.issues) if (i.level!='warn') {warn(i.code+' '+i.owner+' '+i.resource+'\n');return false;}
	return true;
};
