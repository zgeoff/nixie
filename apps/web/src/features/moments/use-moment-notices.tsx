import { useQueries } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { ShownThread, TimelineNotes } from '../../system/modules/types.ts';
import { reverseValues } from '../../system/utils/reverse-values.ts';
import { sortValues } from '../../system/utils/sort-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MomentNotice } from './moment-notice.tsx';
import { readListedMoments } from './read-listed-moments.ts';

// Every moment that the thread's agents kept, each as a line under the turn that kept it.
export function useMomentNotices(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();

  const reads = useQueries({
    queries: thread.inboxIDs.map((inboxID) => ({
      queryKey: [...buildOperationKey('moments.find'), 'every', inboxID],
      queryFn: () =>
        readListedMoments((name, input) => runRead(nixie, name, input), { threadID: inboxID }),
    })),
  });

  // nixie answers the newest first, also of two kept in one millisecond.
  const oldestFirst = reverseValues(reads.flatMap((read) => read.data ?? []));
  const moments = sortValues(oldestFirst, (first, second) => first.keptAtMs - second.keptAtMs);

  return {
    notes: moments.map((moment) => ({ key: moment.momentID, atMs: moment.keptAtMs })),
    isFailed: reads.some((read) => read.isError),
    retry: () => {
      for (const read of reads) {
        void read.refetch();
      }
    },
    render: (notes) => {
      const keys = new Set(notes.map((note) => note.key));

      return moments
        .filter((moment) => keys.has(moment.momentID))
        .map((moment) => <MomentNotice key={moment.momentID} moment={moment} />);
    },
  };
}
