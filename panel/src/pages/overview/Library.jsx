// The tile library: every tile type by group, to add to the overview while it is being arranged.
// It stays open, so several can be added in a row; types this router can't show are listed last
// with the reason.
import { tr } from '../../i18n/language.js';
import { IconCheck, IconPlus } from '../../components/icons.jsx';
import { Button } from '../../ui/Fields.jsx';
import { Dialog } from '../../ui/Feedback.jsx';
import { GROUPS, TYPES, TYPE_IDS } from '../../lib/overview/catalog.js';
import { DEFAULT_LAYOUT, canAdd } from '../../lib/overview/layout.js';
import { availability } from '../../lib/overview/hardware.js';
import { GROUP_TITLES, TILES, reasonText } from './registry.js';

export default function Library({ layout, caps, onAdd, onClose }) {
  const unavailable = TYPE_IDS.filter((type) =>
    availability(caps, type).ok === false && !DEFAULT_LAYOUT.some((tile) => tile.type === type)
  );
  const count = (type) => layout.tiles.filter((t) => t.type === type).length;
  return (
    <Dialog
      title={tr('添加卡片')}
      wide
      onClose={onClose}
      // Not a primary button: on a phone the dialog would add 取消 beside it, which here would
      // close the library like 完成 does without undoing what was added.
      footer={<Button onClick={onClose}>{tr('完成')}</Button>}
    >
      <div className="ov-lib">
        {GROUPS.map((group) => {
          const types = TYPE_IDS.filter((type) => TYPES[type].group === group && !unavailable.includes(type));
          if (!types.length) return null;
          return (
            <section key={group} className="ov-lib__group" aria-labelledby={'ov-lib-' + group}>
              <h3 className="ov-lib__heading" id={'ov-lib-' + group}>
                {GROUP_TITLES[group]()}
              </h3>
              <ul className="ov-lib__list">
                {types.map((type) => {
                  const def = TILES[type];
                  const n = count(type);
                  const room = canAdd(layout, type);
                  return (
                    <li key={type} className="card ov-lib__item">
                      <span className="tile__icon" aria-hidden="true">
                        <def.icon size={17} />
                      </span>
                      <span className="ov-lib__text">
                        <b>{def.title()}</b>
                        <span>{def.blurb()}</span>
                      </span>
                      {room ? (
                        <Button onClick={() => onAdd(type)} aria-label={n ? tr('再加一张“{0}”', def.title()) : tr('添加“{0}”', def.title())}>
                          <IconPlus size={15} />
                          {n ? tr('再加一张') : tr('添加')}
                        </Button>
                      ) : (
                        <Button disabled>
                          <IconCheck size={15} />
                          {n ? tr('已添加') : tr('已满')}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
        {unavailable.length > 0 && (
          <details className="more ov-lib__unavailable">
            <summary>{tr('本机不可用（{0}）', unavailable.length)}</summary>
            <ul className="ov-lib__list">
              {unavailable.map((type) => {
                const def = TILES[type];
                return (
                  <li key={type} className="card ov-lib__item" data-disabled="">
                    <span className="tile__icon" aria-hidden="true">
                      <def.icon size={17} />
                    </span>
                    <span className="ov-lib__text">
                      <b>{def.title()}</b>
                      <span>{reasonText(availability(caps, type).reason)}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </details>
        )}
      </div>
    </Dialog>
  );
}
