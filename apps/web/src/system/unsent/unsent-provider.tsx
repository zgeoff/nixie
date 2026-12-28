import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { subscribeToBrowserWake } from '../live/subscribe-to-browser-wake.ts';
import { useLiveFeed } from '../live/use-live-feed.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { createUnsentSender } from './create-unsent-sender.ts';
import { UnsentContext } from './unsent-context.ts';

export interface UnsentProviderProps {
  readonly children: ReactNode;
  readonly sessionID: string;

  // runs when nixie refuses the session on a send
  readonly onSignedOut: () => void;
}

// Sends the messages you wrote from above every page, so a move to another page stops none.
export function UnsentProvider(props: UnsentProviderProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const feed = useLiveFeed();

  const [sender] = useState(() =>
    createUnsentSender({
      nixie,
      sessionID: props.sessionID,
      sends: modules.flatMap((module) => module.sends ?? []),
      onSignedOut: props.onSignedOut,
    }),
  );

  useEffect(() => sender.start(), [sender]);

  // A phone that slept may have missed the moment nixie came back.
  useEffect(() => {
    const stopOnline = subscribeToBrowserWake(sender.wake);

    const stopShown = nixie.page.subscribe((isShown) => {
      if (isShown) {
        sender.wake();
      }
    });

    return () => {
      stopOnline();
      stopShown();
    };
  }, [nixie, sender]);

  // The browser can still hold a send whose message or action was forgotten before its answer arrived.
  useEffect(
    () =>
      feed.subscribe((event) => {
        const eventKind = event.kind === 'event' ? event.event.eventKind : null;

        if (event.kind === 'opened') {
          sender.lookAgain();
        } else if (
          event.kind === 'event' &&
          (eventKind === 'events.erased' || event.event.erased)
        ) {
          const subject = event.event.subject;

          if (subject.type === 'threads.message') {
            sender.lookAgain(subject.id);
          } else if (subject.type === 'kernel.action') {
            sender.lookAgain(null);
          }
        } else if (eventKind === 'kernel.action-settled') {
          sender.lookAtAsked();
        }
      }),
    [feed, sender],
  );

  // Only a message the browser would not store goes with the page.
  useEffect(() => {
    const warn = (event: Event): void => {
      if (sender.list().some((entry) => !entry.isStored)) {
        event.preventDefault();
      }
    };

    globalThis.addEventListener('beforeunload', warn);

    return () => {
      globalThis.removeEventListener('beforeunload', warn);
    };
  }, [sender]);

  return <UnsentContext value={sender}>{props.children}</UnsentContext>;
}
