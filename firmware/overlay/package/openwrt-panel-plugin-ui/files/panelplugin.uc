'use strict';
import { connect } from 'ubus';

export function permitted(sid) {
  if (!match(sid || '', /^[a-f0-9]{32}$/) || sid == '00000000000000000000000000000000') return false;
  const bus = connect();
  if (!bus) return false;
  const grant = bus.call('session', 'access', {ubus_rpc_session:sid, scope:'panel-plugin-ui', object:'console', function:'open'});
  return grant?.access == true;
};

export function reject(code) {
  print('Status: ', code, '\r\nCache-Control: no-store\r\nContent-Type: text/plain\r\n\r\n', code, '\n');
  exit(0);
};

export function sameOrigin(env) {
  const site = env.HTTP_SEC_FETCH_SITE, origin = env.HTTP_ORIGIN;
  if (site == 'cross-site' || site == 'same-site') return false;
  const host = (env.HTTPS == 'on' ? 'https://' : 'http://') + env.HTTP_HOST;
  if (origin && origin != host) return false;
  return !env.HTTP_REFERER || env.HTTP_REFERER == host || index(env.HTTP_REFERER, host + '/') == 0;
};
