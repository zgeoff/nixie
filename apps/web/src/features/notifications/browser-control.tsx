import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { P, match } from 'ts-pattern';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { resolveBrowserState } from './resolve-browser-state.ts';
import type { BrowserPush } from './types.ts';

export interface BrowserControlProps {
  readonly push: BrowserPush;

  // The key this browser registers with. null until nixie has made its keys.
  readonly publicKey: string | null;
}

// Says whether notices reach this browser, with the one button that turns them on.
export function BrowserControl(props: BrowserControlProps): ReactNode {
  const push = props.push;
  const publicKey = props.publicKey;
  const queryClient = useQueryClient();
  const press = usePress('notifications.turn-on', publicKey);
  const stateKey = ['notifications-browser', publicKey];

  const state = useQuery({
    queryKey: stateKey,
    queryFn: () =>
      publicKey === null
        ? null
        : resolveBrowserState(push, publicKey, (registration) => runOperation(press, registration)),

    // Each visit asks the browser once, because each ask writes to nixie.
    staleTime: Number.POSITIVE_INFINITY,

    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  });

  const isBlocked = state.data === 'blocked';
  const refetch = state.refetch;

  // You unblock nixie in the browser's settings: in another tab, which hides this one, or in a popover
  // beside the page, which only takes the focus.
  useEffect(() => {
    const readState = (): void => {
      if (isBlocked) {
        void refetch({ cancelRefetch: false });
      }
    };

    globalThis.addEventListener('focus', readState);
    globalThis.document.addEventListener('visibilitychange', readState);

    return () => {
      globalThis.removeEventListener('focus', readState);
      globalThis.document.removeEventListener('visibilitychange', readState);
    };
  }, [isBlocked, refetch]);

  const readAgain = (): Promise<void> => queryClient.invalidateQueries({ queryKey: stateKey });

  const turnOn = useMutation({
    mutationFn: async (key: string) => {
      const registration = await push.register(key);

      if (registration === null) {
        await readAgain();

        return;
      }

      await runOperation(press, registration);

      queryClient.setQueryData(stateKey, 'on');
    },
    onError: readAgain,
  });

  return (
    <section aria-label="This browser" className={pageStyles.stack}>
      {match(state.data)
        .with('unsupported', () => (
          <p>This browser cannot receive notices. Install nixie as an app, or use another one.</p>
        ))
        .with('blocked', () => (
          <p>This browser blocks notices from nixie. Allow them in its site settings.</p>
        ))
        .with('on', () => <p>Notices are on for this browser.</p>)
        .with(P.union('off', null, undefined), (shown) => (
          <button
            className={pageStyles.button}
            disabled={publicKey === null || shown !== 'off' || turnOn.isPending}
            onClick={() => {
              if (publicKey !== null) {
                turnOn.mutate(publicKey);
              }
            }}
            type="button"
          >
            Turn on notices
          </button>
        ))
        .exhaustive()}
      {state.isError ? (
        <p role="alert">This browser did not say whether notices are on. Load the page again.</p>
      ) : null}
      {turnOn.isError && state.data === 'off' ? (
        <p role="alert">Notices did not turn on. Try again.</p>
      ) : null}
    </section>
  );
}
