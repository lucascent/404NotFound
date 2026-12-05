const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

// The value axis of a chart, on round numbers: 2–4 steps of 1, 2, 2.5 or 5 × 10ⁿ, with a little
// room above the highest value. Byte units step in their own scale (1 MB/s, 2 MB/s rather than
// 1 048 576 B/s), all-integer data such as counts or dBm never gets a fractional step, and data
// that never goes below zero starts at zero.
export function niceScale(values, unit = '') {
  const sized = unit === 'rate' || unit === 'bytes';
  const finite = values.filter(Number.isFinite);
  // A loop, not Math.min(...values): a long recording would overflow the argument list.
  let low = finite.length ? Infinity : 0,
    high = finite.length ? -Infinity : 0;
  for (const v of finite) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const span = high - low || Math.abs(high) || 1;
  let hiRaw = high + span * 0.06,
    loRaw = low >= 0 ? 0 : low - span * 0.06,
    k = 0;
  if (sized) {
    // Nothing flowing at all still gets a readable axis: 0 to 1 KB/s.
    k = high < 1 ? 1 : Math.min(4, Math.floor(Math.log(Math.max(hiRaw, 1)) / Math.log(1024)));
    hiRaw = Math.max(hiRaw / 1024 ** k, high < 1 ? 1 : 0);
    loRaw = 0;
  }
  const integers = !sized && finite.every(Number.isInteger);
  const pick = (raw) => {
    const mag = 10 ** Math.floor(Math.log10(raw)),
      n = raw / mag,
      steps = integers && mag < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
    return Math.max(integers ? 1 : 0, steps.find((s) => n <= s + 1e-9) * mag);
  };
  const fit = (step) => [Math.floor(loRaw / step + 1e-9) * step, Math.ceil(hiRaw / step - 1e-9) * step];
  let step = pick((hiRaw - loRaw) / 3),
    [lo, hi] = fit(step);
  if (Math.round((hi - lo) / step) > 4) {
    step = pick((hiRaw - loRaw) / 2);
    [lo, hi] = fit(step);
  }
  const decimals = (String(Number(step.toPrecision(6))).split('.')[1] || '').length,
    suffix = sized ? ' ' + UNITS[k] + (unit === 'rate' ? '/s' : '') : unit ? ' ' + unit : '',
    f = 1024 ** k,
    ticks = [];
  for (let j = 0; lo + j * step <= hi + step / 2; j++) {
    const v = lo + j * step;
    ticks.push({ value: v * f, label: (v === 0 && sized ? '0 B' + (unit === 'rate' ? '/s' : '') : (v + 0).toFixed(decimals) + suffix) });
  }
  return { min: lo * f, max: hi * f, ticks };
}
