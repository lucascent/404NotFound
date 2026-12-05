// The values below define the solver's neutral material. DEFAULT_TUNE adds the panel's presets.
export const TUNE = [
  { key: 'fogMin', value: 0.22, only: ['card', 'pane'] },
  { key: 'fogScale', value: 1 },
  { key: 'veil', value: 0.1, only: ['card', 'pane'] },
  { key: 'blur', value: 1 },
  { key: 'scatter', value: 0.55, only: ['card', 'pane'] },
  { key: 'grain', value: 0.05, only: ['card', 'pane'] },
  { key: 'sat', value: 1 },
  { key: 'tint', value: 1 },
  { key: 'brightLight', value: 1.04 },
  { key: 'brightDark', value: 0.94 },
  { key: 'highlight', value: 1 },
  { key: 'rim', value: 1 },
  { key: 'shadow', value: 1 },
  { key: 'shadowDistance', value: 1 },
  { key: 'radius', value: 40 },
  { key: 'drift', value: 0, only: ['scene'] },
  { key: 'parallax', value: 0, only: ['scene'] },
];

export const SETS = ['card', 'clock', 'pane', 'scene'];
export const knobsOf = set => TUNE.filter(k => (k.only ? k.only.includes(set) : set !== 'scene'));

export const NEUTRAL_TUNE = Object.fromEntries(TUNE.map(k => [k.key, k.value]));

// The sign-in card often crosses sky and land. The solver's blur and fog keep the text legible
// over both. Set fogScale to 1 for the solver's full contrast guarantee.
const CARD = {
  ...NEUTRAL_TUNE,
  fogMin: 0.06,
  fogScale: 0.7,
  veil: 0.05,
  blur: 1.2,
  scatter: 0.35,
  grain: 0.1,
  brightLight: 1,
  brightDark: 0.8,
  highlight: 0.4,
  radius: 35,
};
const CLOCK = { blur: 1.5, tint: 2, radius: 30, highlight: 0 };
// Panels that are read for long stretches keep the solver's own material and its contrast
// guarantee.
const PANE = { radius: 28, blur: 0.4, highlight: 0.05, rim: 0.1 };

const pick = (set, from) => Object.fromEntries(knobsOf(set).map(k => [k.key, from[k.key]]));
export const DEFAULT_TUNE = {
  card: pick('card', CARD),
  clock: pick('clock', { ...CARD, ...CLOCK }),
  pane: pick('pane', { ...NEUTRAL_TUNE, ...PANE }),
  scene: pick('scene', CARD),
};

// What the solver reads for one surface: its set over the neutral values.
export const surfaceTune = set => ({ ...NEUTRAL_TUNE, ...set });
