import { useQuery } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { TimelineNotes } from '../../system/modules/types.ts';
import { reverseValues } from '../../system/utils/reverse-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MomentNotice } from './moment-notice.tsx';
import { readListedMoments } from './read-listed-moments.ts';

// Every moment that the thread kept, each as a line under the turn that kept it.
export function useMomentNotices(threadID: string): TimelineNotes {
  const nixie = useNixieClient();

  const found = useQuery({
    queryKey: [...buildOperationKey('moments.find'), 'every', threadID],
    queryFn: () => readListedMoments((name, input) => runRead(nixie, name, input), { threadID }),
  });

  const moments = found.data ?? [];

  return {
    notes: moments.map((moment) => ({ key: moment.momentID, atMs: moment.keptAtMs })),
    isFailed: found.isError,
    retry: () => {
      void found.refetch();
    },
    render: (notes) => {
      const keys = new Set(notes.map((note) => note.key));

      return reverseValues(moments.filter((moment) => keys.has(moment.momentID))).map((moment) => (
        <MomentNotice key={moment.momentID} moment={moment} />
      ));
    },
  };
}
