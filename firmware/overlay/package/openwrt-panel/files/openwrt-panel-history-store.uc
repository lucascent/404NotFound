'use strict';

import * as fs from 'fs';
import { sha256, sha256_file } from 'digest';
import { deflate, inflate, deflater, inflater } from 'zlib';
import { cursor } from 'uci';

export const directory = '/etc/panel/history';
const archive = directory + '/versions', temporary = directory + '/versions.tmp', objectsDir = directory + '/objects';
const quota = 2000000, keep = 200, chunk = 32768;
const fixed = {};
for (let path in split(trim(fs.readfile('/usr/share/openwrt-panel/history-text-paths') || ''), '\n'))
	if (substr(path, 0, 5) == '/etc/' && index(path,'/etc/panel/') != 0 && path != '/etc/shadow') fixed[path] = true;

export function uciPackage(path) {
	return type(path) == 'string' ? match(path,/^\/etc\/config\/([A-Za-z0-9_][A-Za-z0-9_-]*)$/)?.[1] : null;
};

const families = [
	['/etc/config', null],
	['/etc/apk/keys', /^[A-Za-z0-9_+-][A-Za-z0-9_.+-]*\.pem$/],
	['/etc/openwrt-panel/wifi', /^[a-f0-9]{32}\.pem$/],
	['/etc/openwrt-panel/ddns', /^[A-Za-z0-9_]{1,80}-(ip|update)\.sh$/],
	['/etc/internet-detector', /^(up|down|regular|public-ip)-script\.[A-Za-z0-9_]{1,80}$/],
	['/etc/cloudflared', /^[A-Za-z0-9_+-][A-Za-z0-9_.+-]*\.(yml|yaml|json|pem|crt|key)$/]
];

function familyMember(family, name) {
	if (family[1]) return !!match(name, family[1]);
	// Keep regular sidecars, including hidden package-manager files. Both of
	// these exact temporary name formats occur during an atomic config write.
	return !!length(name) && length(name)<=255 && name!='.' && name!='..' && !match(name,/[[:cntrl:]\/]/) &&
		!match(name,/^\.[A-Za-z0-9_][A-Za-z0-9_-]*\.uci-[A-Za-z0-9]{6}$/) && !match(name,/^\.panel-history-[a-f0-9]{32}$/);
};

export function allowed(path) {
	if (type(path) != 'string' || !length(path) || length(path) > 512) return false;
	if (fixed[path]) return true;
	for (let family in families)
		if (fs.dirname(path) == family[0] && path == family[0] + '/' + fs.basename(path) && familyMember(family, fs.basename(path))) return true;
	return false;
};

export function privateDirectory(path) {
	let st = fs.lstat(path);
	if (!st) { if (!fs.mkdir(path, 0700) && !fs.lstat(path)) die('io'); st = fs.lstat(path); }
	if (st.type != 'directory' || fs.realpath(path) != path || st.uid != 0) die('io');
	if ((st.mode & 0777) != 0700 && !fs.chmod(path, 0700)) die('io');
};

function sameFile(a,b) {
	return a && b && a.inode==b.inode && a.dev.major==b.dev.major && a.dev.minor==b.dev.minor;
}

function opened(path) {
	if (!allowed(path) || fs.realpath(path) != path) die('conflict');
	const old = fs.lstat(path);
	if (old?.type != 'file') die('conflict');
	const fd = fs.open(path, 're');
	if (!fd) die('io');
	const stat = fs.stat('/proc/self/fd/' + fd.fileno());
	if (!sameFile(stat,old) || stat.type != 'file' || (stat.nlink>1 && sameFile(stat,fs.stat('/etc/shadow')))) { fd.close(); die('conflict'); }
	return fd;
};

export function defaultMode(path) {
	const st = fs.lstat(path);
	if (st?.type == 'file') return st.mode & 0777;
	if (path == '/etc/rc.local') return 0755;
	if (match(path, /^\/etc\/(openwrt-panel\/ddns|internet-detector)\//)) return 0700;
	return 0600;
};

export function iso(epoch) {
	const t = gmtime(epoch);
	return sprintf('%04d-%02d-%02dT%02d:%02d:%02dZ',t.year,t.mon,t.mday,t.hour,t.min,t.sec);
};

export function fingerprint(manifest) {
	// Sorted pathname-NUL-digest-NUL pairs are unambiguous even for empty files.
	let parts = [];
	for (let p in sort(keys(manifest))) push(parts, p, '\0', manifest[p], '\0');
	return sha256(join('', parts));
};

export function randomToken() {
	const f = fs.open('/dev/urandom', 'r');
	if (!f) die('io');
	const token = hexenc(f.read(16)); f.close();
	if (length(token) != 32) die('io');
	return token;
};

export function baselineSize(manifest) {
	const reader=cursor('/etc/config','/tmp/.panel-history-no-deltas');
	const result={configs:0,options:0,files:0};
	for (let path in keys(manifest)) {
		const name=uciPackage(path);
		if (!name) {result.files++;continue;}
		result.configs++;
		reader.foreach(name,null,s=>{
			for (let name in keys(s)) if (substr(name,0,1)!='.') result.options++;
		});
	}
	return result;
};


function equal(a, b) { return sprintf('%J', a) == sprintf('%J', b); }

export function openStore(readOnly) {
	privateDirectory('/etc/panel'); privateDirectory(directory); privateDirectory(objectsDir);
	let state, disk, buffer = {}, observed = {}, rawPaths = {}, meta = {};
	function initial() {
		return { schema: 1, seq: 0, entries: [], manifests: {}, baseline: null, origin: null,
			head: null, warning: null, skipped: null, pending: null, pins: {}, restore: null };
	}
	function sweep(blobs) {
		for (let name in fs.lsdir(objectsDir) || [])
			if (match(name,/^[a-f0-9]{64}$/) && !blobs[name] && !fs.unlink(objectsDir+'/'+name)) die('io');
	}
	function load() {
		state=initial(); meta={};
		if (!readOnly) fs.unlink(temporary);
		if (fs.lstat(archive)) {
			if (fs.realpath(archive)!=archive || fs.lstat(archive).type!='file' || fs.stat(archive).size>quota) die('io');
			try { state=json(inflate(fs.readfile(archive))); } catch(e) { die('io'); }
			if (state?.schema!=1 || type(state.blobs)!='object' || type(state.manifests)!='object') die('io');
			meta=state.blobs; delete state.blobs;
		}
		if (!readOnly) sweep(meta);
		// disk is the last published reference graph, used to preflight pruning before any old data is removed.
		disk={...state,entries:slice(state.entries),manifests:{...state.manifests},pins:{...state.pins},
			pending:state.pending ? {...state.pending} : null};
	}
	load();


	function packed(hash) {
		if (buffer[hash]) return buffer[hash];
		let item = meta[hash];
		if (item) {
			const path=objectsDir+'/'+hash, st=fs.lstat(path);
			if (st?.type!='file' || fs.realpath(path)!=path || st.size!=item.bytes) die('io');
			const data=fs.readfile(path);
			if (length(data)!=item.bytes || (item.compressedHash && sha256(data)!=item.compressedHash)) die('io');
			return data;
		}
		const path = rawPaths[hash], fd = path && opened(path);
		if (!fd) die('io');
		if (sha256_file('/proc/self/fd/' + fd.fileno()) != hash) { fd.close(); die('conflict'); }
		// Bound compressed working memory even for an enormous external rule list.
		const zip = deflater(), parts = [];
		let count = 0, block;
		while (length(block = fd.read(65536))) {
			if (!zip.write(block, 0)) { fd.close(); die('io'); }
			const data = zip.read() || '';
			count += length(data); if (count > quota) { fd.close(); die('quota'); }
			push(parts,data);
		}
		if (!zip.write('', 4)) { fd.close(); die('io'); }
		push(parts,zip.read() || '');
		if (sha256_file('/proc/self/fd/' + fd.fileno()) != hash) { fd.close(); die('conflict'); }
		fd.close();
		const data = join('',parts);
		if (length(data) > quota) die('quota');
		buffer[hash] = data; return data;
	}
	function contents(hash) {
		if (!match(hash || '', /^[a-f0-9]{64}$/)) die('invalid');
		let value;
		if (!meta[hash] && !buffer[hash] && rawPaths[hash]) {
			let file = opened(rawPaths[hash]); value = file.read('all'); file.close();
		} else value = inflate(packed(hash));
		if (type(value) != 'string' || sha256(value) != hash) die('conflict');
		return value;
	}
	// A multi-megabyte rule list can fit in a much smaller compressed object.
	// Inflate it in bounded blocks when handing its bytes to a file or RPC chunk.
	function consume(hash,receive) {
		if (!meta[hash]?.compressedHash) { receive(contents(hash)); return; }
		const data=packed(hash), zip=inflater();
		for (let i=0; i<length(data); i+=1024) {
			const last=i+1024>=length(data);
			// The inflater reports end-of-stream only on the last input block.
			const done=zip.write(substr(data,i,1024),last ? 4 : 0);
			if (done==null || (last && !done)) die('io');
			if (receive(zip.read() || '')===false) break;
		}
	}
	function writeContents(hash,file) {
		consume(hash,data=>{if (file.write(data)!=length(data)) die('io');});
		if (!file.flush() || sha256_file('/proc/self/fd/'+file.fileno())!=hash) die('io');
	}
	function capture() {
		let paths = { ...fixed }, manifest = {}, modes = {};
		const shadow=fs.stat('/etc/shadow');
		for (let family in families) {
			if (fs.realpath(family[0]) != family[0]) continue;
			for (let item in fs.lsdir(family[0]) || [])
				if (familyMember(family, item)) paths[family[0] + '/' + item] = true;
		}
		for (let p in sort(keys(paths))) {
			const st = fs.lstat(p);
			if (!st || st.type != 'file' || fs.realpath(p) != p || sameFile(st,shadow)) continue;
			const f = opened(p), hash = sha256_file('/proc/self/fd/' + f.fileno()); f.close();
			if (!hash) die('io');
			manifest[p] = hash; modes[p] = st.mode & 0777;
			observed[hash] = st.size; rawPaths[hash] = p;
		}
		const fp = fingerprint(manifest);
		state.manifests[fp] ||= { paths:manifest, modes };
		return {manifest, fingerprint:fp, modes};
	}
	function info(id, side) {
		if (id == 'current') return capture();
		let fp = id == 'baseline' ? state.baseline?.fingerprint : null, stamp=state.baseline?.createdAt;
		if (id != 'baseline') {
			let entry = filter(state.entries, e => e.id == id)[0];
			if (!entry || entry.kind in ['password','service']) die('not_found');
			fp = side == 'before' ? entry.before : entry.after; stamp=entry.time;
		}
		const stored = fp && state.manifests[fp];
		if (!stored) die('not_found');
		return {manifest:stored.paths,fingerprint:fp,modes:stored.modes,time:stamp};
	}
	function ref(m) {
		if (m?.manifest) m = m.manifest;
		const fp = fingerprint(m);
		if (!state.manifests[fp]) {
			const modes = {};
			for (let path in m) modes[path] = defaultMode(path);
			state.manifests[fp] = {paths:m,modes};
		}
		return fp;
	}
	function required(snapshot,entries) {
		const refs={}, objects={};
		function mark(fp) {
			if (!fp || refs[fp]) return;
			const item=snapshot.manifests[fp];
			if (!item) die('io');
			refs[fp]=item;
			for (let p,h in item.paths) objects[h]=true;
		}
		mark(snapshot.baseline?.fingerprint); mark(snapshot.head);
		mark(snapshot.pending?.before); mark(snapshot.pending?.after);
		for (let token,pins in snapshot.pins) for (let h in pins) mark(h);
		for (let entry in entries) {mark(entry.before);mark(entry.after);}
		return {refs,objects};
	}
	const block=fs.stat(directory).blksize || 4096;
	const alloc=n=>int((n+block-1)/block)*block;
	function footprint(blobs) {
		let bytes=0;
		for (let h,b in blobs) bytes+=alloc(b.bytes);
		// ext4 directory entries include name, inode and alignment. Leave two extra directory blocks for growth.
		const dirs=(fs.stat(directory).blocks || 0)*512 + max((fs.stat(objectsDir).blocks || 0)*512,alloc(length(blobs)*96));
		return bytes+dirs+block*2;
	}
	function candidate(snapshot,entries) {
		let needed=required(snapshot,entries),blobs={},bytes=0;
		for (let h in keys(needed.objects)) {
			let size=meta[h]?.size ?? observed[h], n=meta[h]?.bytes ?? length(packed(h));
			if (size==null) die('io');
			bytes+=alloc(n); if (bytes>=quota) return null;
			blobs[h]={size,bytes:n,compressedHash:meta[h]?.compressedHash || sha256(packed(h))};
		}
		const idx=deflate(sprintf('%J',{...snapshot,entries,manifests:needed.refs,blobs}));
		if (idx==null) die('io');
		return {idx,blobs,entries,bytes:alloc(length(idx))};
	}
	function room(a,b,firstBytes) {
		return footprint({...a,...b.blobs}) + firstBytes + b.bytes <= quota;
	}
	function write(path,bytes) {
		const out=fs.open(path,'wxe',0600);
		if (!out) die('io');
		if (out.write(bytes)!=length(bytes) || !out.flush() || !out.close()) {fs.unlink(path);die('io');}
	}
	function publish(plan) {
		let changed=[];
		fs.unlink(temporary);
		try {
			for (let h in keys(plan.blobs)) if (!meta[h]) {
				write(objectsDir+'/'+h,packed(h)); push(changed,objectsDir+'/'+h);
			}
			write(temporary,plan.idx);
			// Persist all referenced data before exposing the index. The previous index stays valid until rename.
			if (system(['/bin/sync',...changed,temporary,objectsDir])!=0 || !fs.rename(temporary,archive)) die('io');
		} catch(e) {
			fs.unlink(temporary);
			for (let path in changed) fs.unlink(path);
			die(e.message);
		}
		if (system(['/bin/sync',directory])!=0) die('io');
		meta=plan.blobs; sweep(meta);
	}
	function flush(mustKeep) {
		const previousBytes=alloc(fs.stat(archive)?.size || 0);
		function fits(n) {
			const entries=slice(state.entries,0,n), plan=candidate(state,entries);
			if (!plan) return null;
			if (room(meta,plan,previousBytes)) return {plan};
			// Preflight both commits. Existing history is untouched if the replacement cannot fit.
			const ids={};for (let e in entries) ids[e.id]=true;
			const oldEntries=filter(disk.entries,e=>!!ids[e.id]);
			if (length(oldEntries)==length(disk.entries)) return null;
			const trimmed=candidate(disk,oldEntries);
			return trimmed && room(meta,trimmed,previousBytes) && room(trimmed.blobs,plan,trimmed.bytes) ? {plan,trimmed} : null;
		}
		let lo=mustKeep?1:0, hi=min(length(state.entries),keep), chosen;
		try {
			chosen=fits(hi);
			if (!chosen) {
				chosen=fits(lo);
				if (!chosen) return false;
				while (lo+1<hi) {
					const mid=int((lo+hi)/2), trial=fits(mid);
					if (trial) {lo=mid;chosen=trial;} else hi=mid;
				}
			}
		} catch(e) { if (e.message=='quota') return false;die(e.message); }
		if (chosen.trimmed) {
			// A restore can reuse a blob present only in the retired entry.
			for (let h in keys(chosen.plan.blobs))
				if (meta[h] && !chosen.trimmed.blobs[h]) buffer[h]=packed(h);
			publish(chosen.trimmed);
		}
		publish(chosen.plan);
		const extraManifests=state.manifests; load();
		for (let fp,m in extraManifests) state.manifests[fp] ||= m;
		return true;
	}


	function warn(skipped) {
		load(); state.warning = 'quota'; state.skipped = skipped;
		if (!flush()) die('quota');
		return {warning:'quota'};
	}
	function currentId(fp) {
		let entry = filter(state.entries,e => e.after == fp && e.kind != 'rollback' && e.kind != 'password')[0];
		return entry?.id || (state.baseline?.fingerprint == fp ? 'baseline' : null);
	}
	function describe(id, side, path, offset, expected) {
		let snap = info(id,side);
		if (expected && expected != snap.fingerprint) die('conflict');
		if (!path) {
			let rows=[],count=0, names=sort(keys(snap.manifest));
			if (offset<0 || offset>length(names)) die('invalid');
			for (let i=offset; i<length(names);i++) {
				const p=names[i],h=snap.manifest[p],row={path:p,hash:h,mode:snap.modes[p] ?? 0600,size:meta[h]?.size ?? observed[h]};
				const bytes=length(sprintf('%J',row));
				if (length(rows) && count+bytes>100000) break;
				push(rows,row);count+=bytes;
			}
			return {fingerprint:snap.fingerprint,paths:rows,next:offset+length(rows)<length(names)?offset+length(rows):null};
		}


		const hash = snap.manifest[path];
		if (!hash || !allowed(path)) die('not_found');
		let size = meta[hash]?.size ?? observed[hash];
		if (offset < 0 || offset > size) die('invalid');
		let value;
		if (id == 'current') {
			const f = opened(path);
			if (sha256_file('/proc/self/fd/' + f.fileno()) != hash || !f.seek(offset)) {f.close();die('conflict');}
			value = f.read(chunk) || ''; f.close();
		} else {
			let position=0; value='';
			consume(hash,data=>{
				const end=position+length(data);
				if (end>offset && position<offset+chunk) {
					const begin=max(0,offset-position);
					value+=substr(data,begin,min(length(data)-begin,chunk-length(value)));
				}
				position=end;
				return position<offset+chunk;
			});
		}
		let next = offset + length(value);
		return {data:b64enc(value),offset,next:next<size?next:null,hash};
	}
	return {
		getState:() => state, info, capture, contents, writeContents, flush, ref, currentId, describe, warn, load,
		pin:(token,manifests) => { state.pins[token] = map(manifests,ref); return true; },
		unpin:(token) => { delete state.pins[token]; },
		size:(h) => meta[h]?.size ?? observed[h],
		close:() => null
	};
};

// Use libuci itself for the metadata index. The page independently renders the raw snapshots.
function sections(text, scratch) {
	let result = {}, types = {}, sequence = [];
	if (!fs.writefile(scratch + '/history',text)) {
		if (length(text)) die('io');
	}
	const uci = cursor(scratch,scratch);
	if (!uci.load('history')) return null;
	uci.foreach('history',null,s => {
		const type = s['.type'], n = types[type] || 0;
		types[type] = n + 1;
		const id = s['.anonymous'] ? '@' + type + '[' + n + ']' : s['.name'];
		delete s['.name']; delete s['.index']; delete s['.anonymous'];
		result[id] = s; push(sequence,id);
	});
	return {result,sequence};
};

function semanticChanges(a,b,terms) {
	const used={}, pairs={};
	function matchBy(identity) {
		const groups={};
		for (let id in a.sequence) {
			const key=identity(id,a.result[id]);
			if (key!=null && !used[id]) {
				groups[key] ||= {ids:[],at:0};
				push(groups[key].ids,id);
			}
		}
		for (let id in b.sequence) {
			if (exists(pairs,id)) continue;
			const key=identity(id,b.result[id]), group=key!=null ? groups[key] : null;
			if (group && group.at<length(group.ids)) {
				const old=group.ids[group.at++];pairs[id]=old;used[old]=true;
			}
		}
	}
	matchBy((id,s)=>substr(id,0,1)=='@' ? null : id);
	matchBy((id,s)=>{
		if (substr(id,0,1)!='@') return null;
		let parts=[];for (let k in sort(keys(s))) push(parts,[k,s[k]]);
		return sprintf('%J',parts);
	});
	matchBy((id,s)=>substr(id,0,1)=='@' && s.name ? sprintf('%J',[s['.type'],s.name]) : null);
	matchBy((id,s)=>substr(id,0,1)=='@' ? s['.type'] : null);
	let subtotal=0;
	function indexSection(id,row) {
		terms[id]=true;terms[row['.type']]=true;
	}
	for (let id in a.sequence) if (!used[id]) {
		const row=a.result[id];indexSection(id,row);
		for (let k in row) if (substr(k,0,1)!='.') terms[k]=true;
		subtotal++;
	}
	for (let id in b.sequence) {
		const row=b.result[id], previous=pairs[id];
		if (previous==null) {
			indexSection(id,row);for (let k in row) if (substr(k,0,1)!='.') terms[k]=true;
			subtotal++;continue;
		}
		const old=a.result[previous];let changed=false;
		for (let k in {...old,...row}) if (!equal(old[k],row[k])) {terms[k]=true;subtotal++;changed=true;}
		if (changed) indexSection(id,row);
	}
	const previousOrder=filter(a.sequence,id=>used[id]);
	const nextOrder=map(filter(b.sequence,id=>exists(pairs,id)),id=>pairs[id]);
	if (!equal(previousOrder,nextOrder)) subtotal++;
	return subtotal;
}


export function summary(before, after, getContents) {
	let names = {}, terms = {}, paths = [], count = 0, scratch;
	for (let p in before) names[p] = true;
	for (let p in after) names[p] = true;
	try {
		for (let p in sort(keys(names))) {
			const old = before[p], next = after[p];
			if (old == next) continue;
			push(paths,p);
			if (!uciPackage(p)) { count++; continue; }
			scratch ||= fs.mkdtemp('/tmp/panel-history-uci.XXXXXX');
			if (!scratch) die('io');
			const a = old ? sections(getContents(old),scratch) : {result:{},sequence:[]};
			const b = next ? sections(getContents(next),scratch) : {result:{},sequence:[]};
			if (!a || !b) { count++; continue; }
			count += semanticChanges(a,b,terms) || 1;
		}
	} catch (e) {
		if (scratch) { fs.unlink(scratch + '/history');fs.rmdir(scratch); }
		die(e.message);
	}
	if (scratch) {fs.unlink(scratch + '/history');fs.rmdir(scratch);}
	return {count,paths,terms:keys(terms)};
};

