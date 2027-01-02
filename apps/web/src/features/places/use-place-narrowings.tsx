import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ShownThread, TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { ChangeNotice } from '../../system/timeline/change-notice.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectPlaceNarrowings } from './collect-place-narrowings.ts';
import { formatPlaceNarrowing } from './format-place-narrowing.ts';

// The most actions one read of the activity list returns.
const actionLimit = 200;

// A line in the thread for each place its agents blocked or took off the list, among nixie's latest
// actions.
export function usePlaceNarrowings(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();

  const activity = useQuery(
    buildOperationQuery(nixie, 'kernel.activity', { newestFirst: true, limit: actionLimit }),
  );

  const narrowings = collectPlaceNarrowings(activity.data?.records ?? [], thread.inboxIDs);

  return {
    notes: narrowings.map((narrowing) => ({
      key: narrowing.key,
      atMs: narrowing.atMs,
      action: { actionID: narrowing.key, label: formatPlaceNarrowing(narrowing) },
    })),
    isFailed: activity.isError,
    retry: () => {
      void activity.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const shown = new Map(narrowings.map((narrowing) => [narrowing.key, narrowing]));

      return notes.map((note) => {
        const narrowing = shown.get(note.key);

        return narrowing === undefined ? null : (
          <ChangeNotice
            aria-label="place narrowed"
            key={note.key}
            summary={formatPlaceNarrowing(narrowing)}
            tone="sky"
          />
        );
      });
    },
  };
}
