import { tr } from '../i18n/language.js';
import { LIVE_RATES, setLiveRate, useLiveRate } from '../lib/liveRate.js';
import { Segmented } from './Fields.jsx';

const options = () => LIVE_RATES.map((ms) => [ms, tr('{0} 秒', ms / 1000)]);

// How often the live charts sample. `value`/`onChange` make it a draft (a dialog that applies on
// save); without them it changes the panel's choice at once.
export function LiveRatePicker({ value, onChange, float }) {
  const current = useLiveRate();
  return (
    <Segmented
      float={float}
      label={tr('刷新间隔')}
      title={tr('刷新间隔')}
      options={options()}
      value={value ?? current}
      onChange={onChange ?? setLiveRate}
    />
  );
}
