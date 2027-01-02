import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { useFullscreen } from './use-fullscreen.ts';

export function FullscreenButton(): ReactNode {
  const fullscreen = useFullscreen();

  if (!fullscreen.isAvailable) {
    return null;
  }

  return (
    <Pressable
      kind="plain"
      size="medium"
      onClick={fullscreen.toggle}
      label={fullscreen.isFullscreen ? 'Leave full screen' : 'Full screen'}
    />
  );
}
