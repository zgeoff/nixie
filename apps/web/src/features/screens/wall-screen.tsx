import type { ReactNode } from 'react';
import { FullScreenPage } from './full-screen-page.tsx';
import { ScreensProvider } from './screens-provider.tsx';

export interface WallScreenProps {
  readonly onSignedOut: () => void;
}

// All that a wall screen's session shows, whatever address it opened.
export function WallScreen(props: WallScreenProps): ReactNode {
  return (
    <ScreensProvider onSignedOut={props.onSignedOut}>
      <FullScreenPage onClose={null} />
    </ScreensProvider>
  );
}
