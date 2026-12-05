import { tr } from '../i18n/language.js';
import { useState } from 'react';
import { useScene } from '../scene/SceneProvider.jsx';
import { DEFAULT_TUNE } from '../scene/tuning.js';
import { loadTune, saveTune } from '../scene/userTune.js';
import { ScrollArea } from '../ui/ScrollArea.jsx';

// The frosted glass, adjusted by hand. Panels (set "pane": sidebar, tiles, tabs) and the moving
// picture behind them (set "scene"). Every change re-solves the glass on the next frame and is
// kept in this browser.
const GROUPS = [
  {
    title: '磨砂',
    knobs: [
      ['pane', 'blur', '模糊', 0, 2.5, 0.05],
      ['pane', 'fogScale', '雾化', 0, 1.5, 0.05],
      ['pane', 'fogMin', '最低雾化', 0, 0.6, 0.01],
      ['pane', 'veil', '柔光', 0, 0.4, 0.01],
      ['pane', 'scatter', '散射', 0, 1, 0.01],
      ['pane', 'grain', '颗粒', 0, 0.3, 0.01],
    ],
  },
  {
    title: '色彩',
    knobs: [
      ['pane', 'sat', '饱和度', 0.5, 1.8, 0.02],
      ['pane', 'tint', '染色', 0, 3, 0.05],
      ['pane', 'brightLight', '亮色亮度', 0.8, 1.3, 0.01],
      ['pane', 'brightDark', '暗色亮度', 0.6, 1.2, 0.01],
    ],
  },
  {
    title: '光影',
    knobs: [
      ['pane', 'highlight', '高光', 0, 2, 0.05],
      ['pane', 'rim', '边缘光', 0, 2, 0.05],
      ['pane', 'shadow', '阴影', 0, 2, 0.05],
      ['pane', 'shadowDistance', '阴影距离', 0, 2, 0.05],
      ['pane', 'radius', '圆角', 12, 40, 1, 'px'],
    ],
  },
  {
    title: '背景',
    knobs: [
      ['scene', 'drift', '漂移', 0, 1, 0.05],
      ['scene', 'parallax', '视差', 0, 1, 0.05],
    ],
  },
];

const shown = (v, step, unit) => (unit ? Math.round(v) + unit : v.toFixed(step < 0.05 ? 2 : step < 1 ? 2 : 0));

export function GlassTuner({ id }) {
  const scene = useScene();
  const [tune, setTune] = useState(loadTune);
  const apply = (next) => {
    setTune(next);
    scene.setTune(next);
    saveTune(next);
  };
  const change = (set, key, v) => apply({ ...tune, [set]: { ...tune[set], [key]: v } });
  const changed = GROUPS.some((g) => g.knobs.some(([set, key]) => tune[set][key] !== DEFAULT_TUNE[set][key]));

  return (
    <ScrollArea className="tuner-area" boxClassName="tuner" id={id}>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="tuner__group">
          <legend className="tuner__head">{tr(g.title)}</legend>
          {g.knobs.map(([set, key, label, min, max, step, unit]) => {
            const v = tune[set][key];
            const base = DEFAULT_TUNE[set][key];
            return (
              <label key={set + key} className="tuner__row">
                <span className="tuner__label">
                  {tr(label)}
                  {v !== base && (
                    <button
                      type="button"
                      className="tuner__undo"
                      title={tr('恢复这一项')}
                      aria-label={tr('恢复{0}', tr(label))}
                      onClick={(e) => {
                        e.preventDefault();
                        change(set, key, base);
                      }}
                    />
                  )}
                </span>
                <span className="tuner__value">{shown(v, step, unit)}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={v}
                  style={{ '--fill': ((v - min) / (max - min)) * 100 + '%' }}
                  onChange={(e) => change(set, key, Number(e.target.value))}
                  onDoubleClick={() => change(set, key, base)}
                />
              </label>
            );
          })}
        </fieldset>
      ))}
      <button type="button" className="sbtn tuner__reset" disabled={!changed} onClick={() => apply(DEFAULT_TUNE)}>
        {tr('恢复默认')}
      </button>
    </ScrollArea>
  );
}
