import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNotes } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { LISTED_MOMENTS } from './constants.ts';
import { MomentNotice } from './moment-notice.tsx';

// The newest moments that the thread kept, each as a line under the turn that kept it.
export function useMomentNotices(threadID: string): TimelineNotes {
  const nixie = useNixieClient();

  const found = useQuery(
    buildOperationQuery(nixie, 'moments.find', {
      threadID,
      includeRetired: true,
      limit: LISTED_MOMENTS,
    }),
  );

  const moments = found.data?.moments ?? [];

  return {
    notes: moments.map((moment) => ({ key: moment.momentID, atMs: moment.keptAtMs })),
    isFailed: found.isError,
    retry: () => {
      void found.refetch();
    },
    render: (notes) => {
      const keys = new Set(notes.map((note) => note.key));

      return moments
        .filter((moment) => keys.has(moment.momentID))
        .toReversed()
        .map((moment) => <MomentNotice key={moment.momentID} moment={moment} />);
    },
  };
}
