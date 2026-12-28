import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CODE_RUN_SUBJECT_TYPE, FORGOTTEN_RUN_KEY } from './constants.ts';

interface ForgottenRunsProps {
  readonly children: ReactNode;
}

// A file or tool result can open after another tab forgot its run.
export function ForgottenRuns(props: ForgottenRunsProps): ReactNode {
  const feed = useLiveFeed();
  const client = useQueryClient();

  useEffect(() => {
    client.setQueryDefaults([FORGOTTEN_RUN_KEY], { gcTime: Infinity });

    return feed.subscribe((change) => {
      if (
        change.kind === 'event' &&
        change.event.eventKind === ERASED_EVENT_KIND &&
        change.event.subject.type === CODE_RUN_SUBJECT_TYPE
      ) {
        client.setQueryData([FORGOTTEN_RUN_KEY, change.event.subject.id], true);
      }
    });
  }, [client, feed]);

  return props.children;
}
