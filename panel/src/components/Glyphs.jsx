import { useLayoutEffect } from 'react';
import { useScene } from '../scene/SceneProvider.jsx';

// Type straight on the picture, one span per character, so that each can take the ink that
// reads on the light under it (scene.js registerInk): over a bright sky and a dark ridge in the
// same line, the characters on the sky are dark and those on the ridge light. The text stays a
// plain run of characters in the DOM, so it wraps, selects and copies as it did; spaces stay
// bare text, so lines still break between words.
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const splitGlyphs = text => (segmenter ? Array.from(segmenter.segment(text), s => s.segment) : Array.from(text));

export function Glyphs({ text }) {
  return splitGlyphs(String(text ?? '')).map((g, i) => (/^\s+$/.test(g) ? g : <span key={i} className="bare-char">{g}</span>));
}

// Makes the characters inside ref's element pick their own ink.
export function useInk(ref, on = true) {
  const scene = useScene();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    scene.registerInk(el);
    return () => scene.unregisterInk(el);
  }, [scene, ref, on]);
}
