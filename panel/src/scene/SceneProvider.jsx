import { createContext, useContext, useLayoutEffect, useState } from 'react';
import { createScene } from './scene.js';
import { loadTune } from './userTune.js';

const SceneContext = createContext(null);

export function SceneProvider({ children }) {
  const [scene] = useState(() => {
    const created = createScene();
    created.setTune(loadTune());
    // For checking the scene's choices from the console while developing (scene.inspect()).
    if (import.meta.env.DEV) window.__panelScene = created;
    return created;
  });
  return <SceneContext.Provider value={scene}>{children}</SceneContext.Provider>;
}

export function useScene() {
  const scene = useContext(SceneContext);
  if (!scene) throw new Error('useScene() outside <SceneProvider>');
  return scene;
}

// Makes an element a surface of the scene: its material is re-solved for whatever is behind it.
// set: the tuning panel's set of knobs it follows ('card' or 'clock').
export function useSurface(ref, tier, set = 'card') {
  const scene = useScene();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    scene.register(el, tier, set);
    return () => scene.unregister(el);
  }, [scene, ref, tier, set]);
}
