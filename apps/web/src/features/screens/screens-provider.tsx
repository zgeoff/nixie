import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { createScreenFeed } from './create-screen-feed.ts';
import { readAreaSize } from './read-area-size.ts';
import { ScreenFeedContext } from './screen-feed-context.ts';

export interface ScreensProviderProps {
  readonly children: ReactNode;
  readonly onSignedOut: () => void;
}

// Holds the connection of this browser's screen while any page of nixie is open, so the assistant can
// put something on it that you find when you look.
export function ScreensProvider(props: ScreensProviderProps): ReactNode {
  const nixie = useNixieClient();
  const signedOut = useRef(props.onSignedOut);

  const [feed] = useState(() =>
    createScreenFeed(nixie, {
      onSignedOut: () => {
        signedOut.current();
      },
    }),
  );

  useEffect(() => {
    signedOut.current = props.onSignedOut;
  }, [props.onSignedOut]);

  useEffect(() => feed.start(), [feed]);

  useEffect(() => {
    const report = (): void => {
      feed.setWindowSize(readAreaSize(null));
    };

    report();

    const theme = new MutationObserver(report);

    globalThis.addEventListener('resize', report);
    theme.observe(globalThis.document.documentElement, { attributeFilter: ['data-theme'] });

    return () => {
      globalThis.removeEventListener('resize', report);
      theme.disconnect();
    };
  }, [feed]);

  return <ScreenFeedContext value={feed}>{props.children}</ScreenFeedContext>;
}
