// This import is eliminated by Vite for production and real-router development.
export function mockUrl() {
  const params = new URLSearchParams(location.search);
  const query = new URLSearchParams();
  const mode = params.get('mock');
  if (['expire', 'rollback', 'switch'].includes(mode)) query.set('mock', mode);
  // The simulated hardware (mock/hardware.js), e.g. ?hw=x86+wifi+modem.
  if (params.get('hw')) query.set('hw', params.get('hw'));
  return query.size ? '/ubus?' + query : '/ubus';
}
