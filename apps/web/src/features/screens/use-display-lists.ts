import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// Both pages show placements, including ones that expire without a new event.
export function useDisplayLists() {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'screens.list', {}));

  const widgets = useQuery(
    buildOperationQuery(nixie, 'screens.list-widgets', { includeRetired: true }),
  );

  const refreshScreens = listed.refetch;
  const refreshWidgets = widgets.refetch;

  const refresh = useCallback(() => {
    void refreshScreens();
    void refreshWidgets();
  }, [refreshScreens, refreshWidgets]);

  useEffect(() => {
    const nowMs = nixie.now();
    let nextMs = Infinity;

    for (const screen of listed.data ?? []) {
      const untilMs = screen.showing?.kind === 'show' ? screen.showing.until : null;

      if (untilMs !== null && untilMs > nowMs) {
        nextMs = Math.min(nextMs, untilMs);
      }

      for (const region of screen.layout?.regions ?? []) {
        if (region.until !== null && region.until > nowMs) {
          nextMs = Math.min(nextMs, region.until);
        }
      }
    }

    if (nextMs === Infinity) {
      return () => {};
    }

    let unsubscribe = () => {};

    const stop = nixie.startTimer(() => {
      if (nixie.page.isShown()) {
        refresh();
      } else {
        unsubscribe = nixie.page.subscribe((shown) => {
          if (shown) {
            unsubscribe();
            refresh();
          }
        });
      }
    }, nextMs - nowMs);

    return () => {
      stop();
      unsubscribe();
    };
  }, [listed.data, listed.dataUpdatedAt, nixie, refresh]);

  return { listed, widgets, refresh };
}
