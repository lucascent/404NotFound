import { forwardRef, useCallback, useRef } from 'react';
import { useSurface } from '../scene/SceneProvider.jsx';
import { useInk } from './Glyphs.jsx';

// A surface of the scene. slab: the main pane; float: small controls floating over the picture;
// bare: type straight on the picture, with no glass, only a scrim behind the letters.
// set: the tuning panel's set of knobs it follows. glyphs (bare only): its characters, set with
// <Glyphs>, each take the ink that reads on the picture under them, and no plate is drawn.
export const Glass = forwardRef(function Glass({ as: As = 'div', tier = 'slab', set = 'card', glyphs = false, className = '', children, ...rest }, outer) {
  const ref = useRef(null);
  useSurface(ref, tier, set);
  useInk(ref, glyphs && tier === 'bare');
  const setRef = useCallback(node => {
    ref.current = node;
    if (typeof outer === 'function') outer(node);
    else if (outer) outer.current = node;
  }, [outer]);

  return (
    <As ref={setRef} className={`glass glass--${tier} ${className}`} data-glyphs={glyphs && tier === 'bare' ? '' : undefined} {...rest}>
      {tier !== 'bare' && (
        <span className="glass__body" aria-hidden="true">
          <i className="glass__core" />
          <i className="glass__halo" />
          <i className="glass__milk" />
          <i className="glass__grain" />
          <i className="glass__light" />
        </span>
      )}
      {children}
    </As>
  );
});
