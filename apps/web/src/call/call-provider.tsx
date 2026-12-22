import { useQuery } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { use, useEffect, useState, useSyncExternalStore } from 'react';
import { ClientLockContext } from '../client-lock/client-lock-context';
import { useLiveConnection } from '../live/use-live-connection';
import type { StartTimer } from '../utils/start-platform-timer';
import { useNixieClient } from '../utils/use-nixie-client';
import { CallBar } from './call-bar';
import type { SeenProposals } from './call-context';
import { CallContext } from './call-context';
import { CallEnvironmentContext } from './call-environment';
import { createCallSession } from './create-call-session';

export interface CallProviderProps {
  readonly children: ReactNode;

  // whether the voice feature is on; while it is off the provider offers no call, and renders no
  // audio, call bar or live reads
  readonly isOn: boolean;
  readonly startTimer?: StartTimer;
}

// Holds the call's peer connection, microphone and live reads above the router, so a route change
// never ends the call, and shows the call bar on every route while a call is live. It renders its
// children in the same place whether voice is on or off, so the answer never remounts the page.
export function CallProvider(props: CallProviderProps): ReactNode {
  const nixie = useNixieClient();
  const lock = use(ClientLockContext);
  const environment = use(CallEnvironmentContext);
  const startTimer = props.startTimer ?? nixie.clock.schedule;

  const [session] = useState(() =>
    createCallSession({
      calls: nixie.client.calls,
      environment,
      startTimer,
      now: () => nixie.clock.now(),
      isCovered: lock?.isCovered,
    }),
  );

  const [seenProposals, setSeenProposals] = useState<SeenProposals>({ thread: null, ids: [] });

  useEffect(() => session.dispose, [session]);

  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );

  const covered = lock !== undefined && lock.phase !== 'open';

  useEffect(() => {
    const endCall = async () => {
      try {
        await session.hangUp();
      } catch {
        session.dispose();
      }
    };

    if (
      lock?.pending === true ||
      (lock?.phase === 'locked' &&
        (snapshot.phase === 'reconnecting' ||
          snapshot.phase === 'connecting' ||
          snapshot.phase === 'starting' ||
          snapshot.phase === 'asking'))
    ) {
      ignoreRejection(endCall(), 'a failed hang up still ends the call on this page');
    }
  }, [session, lock?.phase, lock?.pending, snapshot.phase]);

  const sessionID = lock?.state?.sessionID;

  const carriesCall = ['asking', 'starting', 'connecting', 'live', 'reconnecting'].includes(
    snapshot.phase,
  );

  useEffect(() => {
    if (sessionID === undefined || !carriesCall) {
      return () => {};
    }

    const lifetime = Promise.withResolvers<void>();

    const hold = async () => {
      try {
        await globalThis.navigator.locks.request(
          `nixie-call-${sessionID}`,
          { mode: 'shared' },
          () => lifetime.promise,
        );
      } catch {
        lifetime.resolve();
      }
    };

    ignoreRejection(hold(), 'a refused lock only hides this call from the other tabs');

    return () => {
      lifetime.resolve();
    };
  }, [sessionID, carriesCall]);

  const isFollowing =
    !covered &&
    snapshot.callID !== null &&
    (snapshot.phase === 'connecting' ||
      snapshot.phase === 'live' ||
      snapshot.phase === 'reconnecting');

  const view = useQuery({
    ...nixie.queryUtils.calls.get.queryOptions({ input: { callID: snapshot.callID ?? '' } }),
    enabled: isFollowing,
    retry: true,
    retryDelay: 1000,
  });

  const viewData = view.data;
  const viewUpdatedAtMs = view.dataUpdatedAt;
  const refetchView = view.refetch;
  const phase = snapshot.phase;
  const reconnectedAtMs = snapshot.reconnectedAtMs;

  // a read of the call from before a reconnect still says it waits for a reconnect request, so the read is made
  // again, and the old one is never taken
  useEffect(() => {
    if (reconnectedAtMs !== null) {
      ignoreRejection(refetchView(), 'the query keeps its own error');
    }
  }, [reconnectedAtMs, refetchView]);

  useEffect(() => {
    if (viewData !== undefined && isFollowing && viewUpdatedAtMs >= (reconnectedAtMs ?? 0)) {
      session.observe(viewData);
    }
  }, [session, viewData, viewUpdatedAtMs, isFollowing, phase, reconnectedAtMs]);

  return (
    <CallContext
      value={
        props.isOn || snapshot.phase === 'live'
          ? { session, snapshot, seenProposals, setSeenProposals }
          : undefined
      }
    >
      {props.isOn && isFollowing ? <FollowedCall /> : null}
      {props.isOn && !covered ? <CallBar /> : null}
      {props.children}
    </CallContext>
  );
}

// Keeps the live stream open while a call runs, so the server's word on the call reaches the
// device on any page.
function FollowedCall(): ReactNode {
  useLiveConnection();

  return null;
}
