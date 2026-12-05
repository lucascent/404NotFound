import { useEffect, useRef } from 'react';
import { useScene } from '../scene/SceneProvider.jsx';

// The picture behind everything. The scene puts the background images into the stage and moves
// it; React only renders the frame.
export function Backdrop() {
  const scene = useScene();
  const stage = useRef(null);
  useEffect(() => {
    scene.attach(stage.current);
    return () => scene.detach();
  }, [scene]);
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="backdrop__stage" ref={stage} />
      <div className="backdrop__grain" />
      <div className="backdrop__vignette" />
    </div>
  );
}
