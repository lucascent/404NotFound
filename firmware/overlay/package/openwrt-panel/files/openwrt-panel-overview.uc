'use strict';
import * as fs from 'fs';

export function textFile(path) {
	const data = fs.readfile(path);
	return data == null ? null : rtrim(data, '\r\n');
};

export function numberValue(value) {
	if (type(value) == 'int' || type(value) == 'double') return value;
	if (type(value) != 'string' || !match(trim(value), /^[+-]?[0-9]+(\.[0-9]+)?$/)) return null;
	return index(value, '.') < 0 ? int(value, 10) : +value;
};

export function put(obj, key, value) {
	if (value != null && value !== '') obj[key] = value;
};

function entries(path, pattern) {
	const names = fs.lsdir(path);
	if (names == null && fs.error() != 'No such file or directory') die('io');
	return filter(names || [], name => match(name, pattern));
}

export function cpuInfo(sys, proc) {
	const dir = sys + '/devices/system/cpu', first = dir + '/cpu0/cpufreq/';
	const result = { freq: !!fs.stat(first + 'scaling_cur_freq') };
	const ids = entries(dir, /^cpu[0-9]+$/);
	const info = textFile(proc + '/cpuinfo') || '';
	const processor = match(info, /(^|\n)(model name|cpu model|Processor)\s*:\s*([^\n]+)/);
	const hardware = match(info, /(^|\n)(Hardware|system type)\s*:\s*([^\n]+)/);
	put(result, 'model', trim(processor?.[3] || hardware?.[3] || ''));
	const cores = length(ids) || length(match(info, /(^|\n)processor\s*:\s*[0-9]+/g));
	if (cores) result.cores = cores;
	const maxKHz = numberValue(textFile(first + 'cpuinfo_max_freq'));
	if (maxKHz != null) result.maxMHz = maxKHz / 1000.0;
	return result;
};

export function cpu(sys) {
	const dir = sys + '/devices/system/cpu', mhz = [];
	for (let name in entries(dir, /^cpu[0-9]+$/)) {
		const khz = numberValue(textFile(dir + '/' + name + '/cpufreq/scaling_cur_freq'));
		// A missing/offline core must not shift all the following readings.
		if (khz != null) mhz[int(substr(name, 3), 10)] = khz / 1000.0;
	}
	return { mhz };
};

export function dmi(sys) {
	const dir = sys + '/class/dmi/id';
	if (fs.stat(dir)?.type != 'directory') return null;
	const result = {};
	for (let key in ['sys_vendor', 'product_name', 'board_vendor', 'board_name'])
		put(result, key, textFile(dir + '/' + key));
	return result;
};

export function nics(sys) {
	const dir = sys + '/class/net', ports = [];
	for (let name in entries(dir, /./)) {
		const path = dir + '/' + name;
		if (!fs.readlink(path + '/device') || fs.lstat(path + '/wireless') ||
		    fs.lstat(path + '/phy80211') || fs.lstat(path + '/dsa/tagging')) continue;
		const linkType = textFile(path + '/type');
		if (linkType != null && linkType != '1') continue; // ARPHRD_ETHER
		if (match(textFile(path + '/uevent') || '', /(^|\n)DEVTYPE=wwan(\n|$)/i)) continue;
		const nic = { name };
		for (let key, link in { driver: 'driver', bus: 'subsystem' }) {
			const target = fs.readlink(path + '/device/' + link);
			if (target) nic[key] = fs.basename(target);
		}
		put(nic, 'mac', textFile(path + '/address'));
		push(ports, nic);
	}
	return ports;
};

// Runtime PM can suspend a device or its controller independently.
function suspended(device, sys) {
	for (let p = fs.realpath(device); p && index(p, sys + '/') == 0; p = fs.dirname(p)) {
		const state = textFile(p + '/power/runtime_status');
		if (state == 'suspended' || state == 'suspending' || state == 'resuming') return true;
	}
	return false;
}

function activeIO(path) {
	const fields = split(trim(textFile(path + '/inflight') || ''), /[[:space:]]+/);
	return numberValue(fields[0]) > 0 || numberValue(fields[1]) > 0;
}

// NVMe -n does not check autonomous power states. When APST is enabled, only
// sample a controller already serving I/O; a SMART or hwmon read itself is an admin command.
function idleNVMe(controller) {
	const tolerance = textFile(controller + '/power/pm_qos_latency_tolerance_us');
	if (tolerance == null || tolerance == '0') return false;
	for (let ns in fs.glob(controller + '/nvme*n*') || [])
		if (activeIO(ns)) return false;
	return true;
}

export function sensors(sys, countOnly) {
	const hwdir = sys + '/class/hwmon', chips = entries(hwdir, /^hwmon[0-9]+$/);
	const temps = [], fans = [];
	let ntemps = 0, nfans = 0;
	for (let chipID in chips) {
		const dir = hwdir + '/' + chipID;
		const chip = countOnly ? null : textFile(dir + '/name');
		const device = dir + '/device';
		const storage = chip == 'nvme' || chip == 'drivetemp';
		const asleep = storage && (suspended(device, sys) || (chip == 'nvme'
			? idleNVMe(device) : !length(filter(fs.glob(device + '/block/*') || [], activeIO))));
		for (let file in entries(dir, /^(temp|fan)[0-9]+_input$/)) {
			const channel = split(file, '_')[0], fan = index(channel, 'fan') == 0;
			if (fan) nfans++; else ntemps++;
			if (countOnly || asleep) continue;
			const value = numberValue(textFile(dir + '/' + file));
			if (value == null) continue;
			const base = dir + '/' + channel;
			const item = { id: chipID + '/' + channel, label: textFile(base + '_label') || '' };
			put(item, 'chip', chip);
			if (fan) {
				item.rpm = value;
				push(fans, item);
			} else {
				item.value = value / 1000.0;
				const crit = numberValue(textFile(base + '_crit'));
				if (crit != null) item.crit = crit / 1000.0;
				push(temps, item);
			}
		}
	}
	if (!length(chips)) {
		const dir = sys + '/class/thermal';
		for (let zone in entries(dir, /^thermal_zone[0-9]+$/)) {
			const base = dir + '/' + zone;
			if (!fs.stat(base + '/temp')) continue;
			ntemps++;
			if (countOnly) continue;
			const raw = numberValue(textFile(base + '/temp'));
			if (raw == null) continue;
			const item = { id: zone, label: '', value: raw / 1000.0 };
			put(item, 'chip', textFile(base + '/type'));
			push(temps, item);
		}
	}
	return countOnly ? { temps: ntemps, fans: nfans } : { temps, fans };
};

export function diskNames(sys) {
	return entries(sys + '/block', /^(sd[a-z]+|nvme[0-9]+n[0-9]+|mmcblk[0-9]+)$/);
};

function transport(name, block) {
	if (index(name, 'nvme') == 0) return 'nvme';
	if (index(name, 'mmcblk') == 0) return 'mmc';
	const device = fs.realpath(block + '/device') || fs.realpath(block) || '';
	if (match(device, /\/usb[0-9]+\//)) return 'usb';
	if (match(device, /\/ata[0-9]+\//) || trim(textFile(block + '/device/vendor') || '') == 'ATA')
		return 'sata';
	return null;
}

export function diskAsleep(sys, name) {
	const device = sys + '/block/' + name + '/device';
	const state = textFile(device + '/state');
	return suspended(device, sys) || (state != null && state != 'running' && state != 'live') ||
		(index(name, 'nvme') == 0 && idleNVMe(device));
};

function unescapeMount(field) {
	return replace(field, /\\([0-7]{3})/g, (_, octal) => chr(int(octal, 8)));
}

export function disks(sys, proc, statvfs, smart) {
	const result = [], byName = {}, byDev = {};
	for (let name in diskNames(sys)) {
		const block = sys + '/block/' + name;
		const disk = { name, mounts: [] };
		put(disk, 'tran', transport(name, block));
		put(disk, 'model', trim(textFile(block + '/device/model') || textFile(block + '/device/name') || ''));
		const sectors = numberValue(textFile(block + '/size'));
		if (sectors != null) disk.size = sectors * 512;
		for (let key, file in { rota: 'queue/rotational', removable: 'removable' }) {
			const flag = textFile(block + '/' + file);
			if (flag == '0' || flag == '1') disk[key] = flag == '1';
		}
		byName[name] = disk;
		const majorMinor = textFile(block + '/dev');
		if (majorMinor) byDev[majorMinor] = disk;
		for (let part in entries(block, /^[a-z]+[a-z0-9]*[0-9]$/)) {
			if (!fs.stat(block + '/' + part + '/partition')) continue;
			byName[part] = disk;
			const dev = textFile(block + '/' + part + '/dev');
			if (dev) byDev[dev] = disk;
		}
		if (smart && !diskAsleep(sys, name)) {
			const sample = smart(disk, block);
			put(disk, 'temp', sample?.temp);
			put(disk, 'health', sample?.health);
		}
		push(result, disk);
	}

	const mounts = textFile(proc + '/mounts');
	if (mounts == null) die('io');
	for (let line in split(mounts, '\n')) {
		const fields = split(line, ' ');
		if (length(fields) < 3 || index(fields[0], '/dev/') != 0) continue;
		const source = unescapeMount(fields[0]), path = unescapeMount(fields[1]);
		let disk = byName[fs.basename(fs.realpath(source) || source)];
		// /dev/root often disappears after boot. st_dev still identifies the mounted partition.
		if (!disk) {
			const dev = fs.stat(path)?.dev;
			if (dev) disk = byDev[dev.major + ':' + dev.minor];
		}
		if (!disk) continue;
		const mount = { path, fs: fields[2] }, st = statvfs(path);
		if (st?.blocks != null) {
			const unit = st.frsize || st.bsize;
			if (unit) {
				mount.total = st.blocks * unit;
				if (st.bfree != null) mount.used = (st.blocks - st.bfree) * unit;
			}
		}
		push(disk.mounts, mount);
	}
	return { disks: result };
};

const limit = 16 * 1024;
const layoutFile = '/etc/openwrt-panel/overview.json';

function atomicWrite(path, data) {
	const uuid = textFile('/proc/sys/kernel/random/uuid');
	if (!uuid) return false;
	const tmp = path + '.' + uuid;
	const fd = fs.open(tmp, 'wxe', 0600);
	if (!fd) return false;
	const written = fd.write(data) == length(data) && fd.flush();
	const closed = fd.close();
	if (written && closed && fs.rename(tmp, path)) return true;
	fs.unlink(tmp);
	return false;
}

export function layoutGet(path) {
	path ??= layoutFile;
	const raw = fs.readfile(path, limit + 1);
	if (raw == null) return fs.error() == 'No such file or directory' ? { layout: null } : { error: 'io' };
	try {
		const layout = json(raw);
		if (length(raw) <= limit && type(layout) == 'object') return { layout };
	} catch (e) {}
	return { error: 'invalid' };
};

// %J adds whitespace between members. Use the compact encoding for the byte limit and the file.
function compact(value) {
	switch (type(value)) {
	case 'object':
		return '{' + join(',', map(keys(value), k => sprintf('%J', k) + ':' + compact(value[k]))) + '}';
	case 'array':
		return '[' + join(',', map(value, compact)) + ']';
	default:
		return sprintf('%J', value);
	}
}

export function layoutSet(input, path) {
	path ??= layoutFile;
	if (type(input) != 'object' || !exists(input, 'layout')) return { error: 'invalid' };
	const layout = input.layout;
	if (layout === null) {
		if (fs.unlink(path) || fs.error() == 'No such file or directory') return { ok: true };
		return { error: 'io' };
	}
	if (type(layout) != 'object') return { error: 'invalid' };
	const data = compact(layout);
	if (length(data) > limit) return { error: 'too-large' };
	const dir = fs.dirname(path);
	if (!fs.mkdir(dir, 0700) && fs.stat(dir)?.type != 'directory') return { error: 'io' };
	return atomicWrite(path, data) ? { ok: true } : { error: 'io' };
};

// panel.prefs: small panel choices kept on the router, such as a notice someone has read.
// One flat object of scalars. `set` changes one key under a lock so two tabs never drop
// each other's keys; a null value removes it.
const prefsFile = '/etc/openwrt-panel/prefs.json', prefsLimit = 4096;

function prefsRead(path) {
	const raw = fs.readfile(path, prefsLimit + 1);
	if (raw == null) return fs.error() == 'No such file or directory' ? {} : null;
	try {
		const prefs = json(raw);
		if (length(raw) <= prefsLimit && type(prefs) == 'object') return prefs;
	} catch (e) {}
	return null;
}

export function prefsGet(path) {
	const prefs = prefsRead(path ?? prefsFile);
	return prefs == null ? { error: 'invalid' } : { prefs };
};

export function prefsSet(input, path) {
	path ??= prefsFile;
	if (type(input) != 'object' || type(input.key) != 'string' || !match(input.key, /^[a-z][a-z0-9_]{0,39}$/) ||
	    !exists(input, 'value')) return { error: 'invalid' };
	const value = input.value;
	if (value !== null && !(type(value) in ['bool', 'int', 'double']) &&
	    !(type(value) == 'string' && length(value) <= 256)) return { error: 'invalid' };
	const dir = fs.dirname(path);
	if (!fs.mkdir(dir, 0700) && fs.stat(dir)?.type != 'directory') return { error: 'io' };
	const guard = fs.open(path + '.lock', 'ae', 0600);
	if (!guard || !guard.lock('x')) return { error: 'io' };
	// A damaged file is replaced rather than left blocking every later choice.
	const prefs = prefsRead(path) ?? {};
	if (value === null) delete prefs[input.key];
	else prefs[input.key] = value;
	let result;
	if (!length(keys(prefs)))
		result = fs.unlink(path) || fs.error() == 'No such file or directory' ? { ok: true } : { error: 'io' };
	else {
		const data = compact(prefs);
		result = length(data) > prefsLimit ? { error: 'too-large' }
			: atomicWrite(path, data) ? { ok: true } : { error: 'io' };
	}
	guard.close();
	return result;
};

// rpcd launches a fresh process per call. /tmp is per boot. Lock across the read as well
// as publication so two browsers polling the same disk issue just one SMART request.
export function cached(key, ttl, identity, read, complete) {
	const dir = '/tmp/openwrt-panel-overview';
	fs.mkdir(dir, 0700);
	const st = fs.lstat(dir);
	if (st?.type != 'directory' || st.uid != 0 || (st.mode & 077) != 0) die('io');
	const path = dir + '/' + key;
	const guard = fs.open(path + '.lock', 'ae', 0600);
	if (!guard || !guard.lock('x')) die('io');
	const now = clock(true)[0];
	let previous;
	try { previous = json(fs.readfile(path) || 'null'); } catch (e) {}
	if (previous?.identity === identity && previous?.data != null &&
	    (ttl == null || (previous.at <= now && now - previous.at < ttl))) {
		guard.close();
		return previous.data;
	}
	const data = read();
	if (data != null && (!complete || complete(data)))
		atomicWrite(path, sprintf('%J', { at: now, identity, data }));
	guard.close();
	return data;
};
