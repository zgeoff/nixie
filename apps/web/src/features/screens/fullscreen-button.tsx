import type { ReactNode } from 'react';
import { useFullscreen } from './use-fullscreen.ts';

export function FullscreenButton(): ReactNode {
  const fullscreen = useFullscreen();

  if (!fullscreen.isAvailable) {
    return null;
  }

  return (
    <button onClick={fullscreen.toggle} type="button">
      {fullscreen.isFullscreen ? 'Leave full screen' : 'Full screen'}
    </button>
  );
}
