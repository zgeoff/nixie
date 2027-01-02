import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { match } from 'ts-pattern';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PermissionRow } from './permission-row.tsx';
import { resolveBrowserState } from './resolve-browser-state.ts';
import type { BrowserPush } from './types.ts';

export interface BrowserControlProps {
  readonly push: BrowserPush;
}

export function BrowserControl(props: BrowserControlProps): ReactNode {
  const push = props.push;
  const read = useQuery(buildOperationQuery(useNixieClient(), 'notifications.read', {}));
  const publicKey = read.data?.publicKey ?? null;
  const queryClient = useQueryClient();
  const press = usePress('notifications.turn-on', publicKey);
  const turnOff = usePress('notifications.turn-off', publicKey);
  const stateKey = ['notifications-browser', publicKey];

  const state = useQuery({
    queryKey: stateKey,
    enabled: !read.isPending || read.isPaused,
    networkMode: 'always',
    queryFn: (context) =>
      resolveBrowserState(push, publicKey, async (registration) => {
        context.signal.throwIfAborted();
        queryClient.setQueryData(stateKey, 'confirming');

        await runOperation(press, registration);

        if (context.signal.aborted) {
          const held = await push.readHeld();

          if (held.kind === 'off') {
            await runOperation(turnOff, {});
          }
        }
      }),

    // A fresh read writes the subscription to nixie.
    staleTime: Number.POSITIVE_INFINITY,

    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  });

  const refetch = state.refetch;

  const change = useMutation({
    mutationFn: async (registration: ReturnType<BrowserPush['register']> | null) => {
      if (registration === null) {
        await queryClient.cancelQueries({ queryKey: stateKey }, { revert: false });
        await push.unregister();

        queryClient.setQueryData(stateKey, 'off');

        await runOperation(turnOff, {});

        await read.refetch();

        return;
      }

      const registered = await registration;

      if (registered === null) {
        await refetch();

        return;
      }

      await runOperation(press, registered);

      queryClient.setQueryData(stateKey, 'on');
    },
    onError: async (_error, registration) => {
      if (registration !== null) {
        await refetch();
      }
    },
  });

  const pending = change.isPending;

  useEffect(() => {
    const readState = (): void => {
      if (!pending && !document.hidden) {
        void refetch({ cancelRefetch: false });
      }
    };

    globalThis.addEventListener('focus', readState);
    document.addEventListener('visibilitychange', readState);

    return () => {
      globalThis.removeEventListener('focus', readState);
      document.removeEventListener('visibilitychange', readState);
    };
  }, [pending, refetch]);

  const isOn = state.data === 'confirming' || state.data === 'on' || state.data === 'unconfirmed';
  const changing = change.variables === null ? 'Turning off…' : 'Turning on…';

  const status = match(state.data)
    .with(undefined, () => (state.isError ? 'Unknown' : 'Checking…'))
    .with('confirming', () => 'Checking delivery…')
    .with('unconfirmed', () => 'Unconfirmed')
    .with('on', () => 'Notices are on for this browser.')
    .with('blocked', 'blocked-app', () => 'Blocked')
    .with('install', () => 'Home Screen required')
    .with('unsupported', () => 'Unsupported')
    .with('off', () => (publicKey === null ? 'Unavailable' : 'Off'))
    .exhaustive();

  return (
    <PermissionRow
      name="Notifications"
      icon={
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 2v2m0 0a6 6 0 0 1 6 6c0 4 2.5 4.5 2.5 6.5q0 1-1.5 1H5q-1.5 0-1.5-1C3.5 14.5 6 14 6 10a6 6 0 0 1 6-6Zm-2 16.5q2 2 4 0" />
        </svg>
      }
      status={pending ? changing : status}
      description="Get notices for messages, calls and approvals. You may see the text on your lock screen."
      isOn={isOn}
      isDisabled={
        pending || (!isOn && (state.isFetching || state.data !== 'off' || publicKey === null))
      }
      onChange={() => {
        if (isOn) {
          change.mutate(null);
        } else if (publicKey !== null) {
          change.mutate(push.register(publicKey));
        }
      }}
    >
      {(read.isError && !isOn) || state.isError ? (
        <p role="alert">Couldn’t check notifications. Reload the page to try again.</p>
      ) : null}
      {read.data?.publicKey === null ? (
        <p>Notifications aren’t ready yet. Try again later.</p>
      ) : null}
      {state.data === 'unsupported' ? (
        <p>This browser cannot receive notices. Try another browser.</p>
      ) : null}
      {state.data === 'install' ? (
        <p>
          In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then open
          nixie from its icon.
        </p>
      ) : null}
      {state.data === 'blocked-app' ? (
        <p>Open Settings, then Notifications. Select nixie and turn on Allow Notifications.</p>
      ) : null}
      {state.data === 'blocked' ? (
        <p>This browser blocks notices from nixie. Allow them in its site settings.</p>
      ) : null}
      {state.data === 'unconfirmed' ? (
        <p role="alert">
          This browser is subscribed, but nixie couldn’t confirm delivery.{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              if (publicKey === null) {
                void read.refetch();
              } else {
                void refetch();
              }
            }}
          />
        </p>
      ) : null}
      {change.isError && state.data === 'off' && change.variables !== null ? (
        <p role="alert">Notices did not turn on. Try again.</p>
      ) : null}
      {!pending &&
      !isOn &&
      ((change.isError && change.variables === null) ||
        (state.data === 'off' && read.data?.isOn === true)) ? (
        <p role="alert">
          This browser stopped notifications, but nixie couldn’t confirm removal of its address.{' '}
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            onClick={() => {
              change.mutate(null);
            }}
          />
        </p>
      ) : null}
      {change.isError && isOn && change.variables === null ? (
        <p role="alert">Notices did not turn off. Try again.</p>
      ) : null}
    </PermissionRow>
  );
}
