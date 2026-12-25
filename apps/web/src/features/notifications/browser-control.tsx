import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { resolveBrowserState } from './resolve-browser-state.ts';
import type { BrowserPush, BrowserState } from './types.ts';

export interface BrowserControlProps {
  readonly push: BrowserPush;

  // The key this browser registers with. null until nixie has made its keys.
  readonly publicKey: string | null;
}

// Says whether notifications reach this browser, with the one button that changes it.
export function BrowserControl(props: BrowserControlProps): ReactNode {
  const push = props.push;
  const publicKey = props.publicKey;
  const queryClient = useQueryClient();
  const turnOnPress = usePress('notifications.turn-on', publicKey);
  const turnOffPress = usePress('notifications.turn-off', publicKey);
  const stateKey = ['notifications-browser', publicKey];

  const state = useQuery({
    queryKey: stateKey,
    queryFn: () =>
      publicKey === null
        ? null
        : resolveBrowserState(push, publicKey, (registration) =>
            runOperation(turnOnPress, registration),
          ),

    // Each visit asks the browser once, because each ask writes to nixie.
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });

  const showState = (next: BrowserState): void => {
    queryClient.setQueryData(stateKey, next);
  };

  const readAgain = (): Promise<void> => queryClient.invalidateQueries({ queryKey: stateKey });

  const turnOn = useMutation({
    mutationFn: async (key: string) => {
      const registration = await push.register(key);

      if (registration === null) {
        await readAgain();

        return;
      }

      await runOperation(turnOnPress, registration);

      showState('on');
    },
    onError: readAgain,
  });

  const turnOff = useMutation({
    mutationFn: async () => {
      await push.unregister();

      showState('off');

      await runOperation(turnOffPress, {});
    },
  });

  return (
    <section aria-label="This browser" className={pageStyles.stack}>
      {match(state.data)
        .with('unsupported', () => (
          <p>
            This browser can't receive notifications. Install nixie as an app, or use another one.
          </p>
        ))
        .with('blocked', () => (
          <p>This browser blocks notifications from nixie. Allow them in its site settings.</p>
        ))
        .with('on', () => (
          <>
            <p>Notifications are on for this browser.</p>
            <button
              className={pageStyles.button}
              disabled={turnOff.isPending}
              onClick={() => {
                turnOn.reset();
                turnOff.mutate();
              }}
              type="button"
            >
              Turn off
            </button>
          </>
        ))
        .with(P.union('off', null, undefined), (shown) => (
          <button
            className={pageStyles.button}
            disabled={publicKey === null || shown !== 'off' || turnOn.isPending}
            onClick={() => {
              if (publicKey !== null) {
                turnOff.reset();
                turnOn.mutate(publicKey);
              }
            }}
            type="button"
          >
            Turn on
          </button>
        ))
        .exhaustive()}
      {state.isError ? (
        <p role="alert">
          This browser did not say whether notifications are on. Load the page again.
        </p>
      ) : null}
      {turnOn.isError && state.data === 'off' ? (
        <p role="alert">{describeTurnOnError(turnOn.error)}</p>
      ) : null}
      {turnOff.isError ? (
        <p role="alert">
          {describePressError('nixie does not know that this browser is off.', turnOff.error)}
        </p>
      ) : null}
    </section>
  );
}

// The browser's own failure, such as a push service that it can't reach, holds nothing to act on.
function describeTurnOnError(error: unknown): string {
  return error instanceof DOMException
    ? 'Notifications did not turn on. Try again.'
    : describePressError('Notifications did not turn on.', error);
}
