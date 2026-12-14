import type { PushSubscriptionInput } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { routeDataStaleTimeMs } from '../conversation/read-route-session';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { enableNotices } from './enable-notices';
import { readNoticeState } from './read-notice-state';

export interface NoticePageProps {
  readonly navigation?: ReactNode;
}

const layout = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const header = css({ alignItems: 'baseline', display: 'flex', justifyContent: 'space-between' });
const stateKey = ['notice-state'] as const;

// Turns web push on for this browser. nixie sends a notice here when something waits for the user
// and no client shows nixie.
export function NoticePage(props: NoticePageProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isHydrated = useIsHydrated();

  const key = useQuery({
    ...nixie.queryUtils.push.readKey.queryOptions(),
    staleTime: routeDataStaleTimeMs,
  });

  const writeSubscription = (subscription: PushSubscriptionInput) =>
    nixie.client.push.subscribe(subscription);

  const state = useQuery({ queryKey: stateKey, queryFn: () => readNoticeState(writeSubscription) });

  const turnOn = useMutation({
    mutationFn: (publicKey: string) => enableNotices({ publicKey, writeSubscription }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: stateKey }),
  });

  return (
    <main className={layout}>
      <header className={header}>
        <h1 className={css({ fontSize: 'xl', fontWeight: 'bold' })}>Notices</h1>
        {props.navigation}
      </header>
      <p>
        When something waits for you and no client shows nixie, nixie sends this browser a notice
        with a count. Automatic locking hides the count even when the browser is open. Tap the
        notice to open the proposals.
      </p>
      {renderControl({
        publicKey: key.data?.publicKey,
        isKeyLoaded: key.isSuccess,
        state: state.data,
        isReady: isHydrated && !turnOn.isPending,
        onTurnOn: (publicKey) => {
          turnOn.mutate(publicKey);
        },
      })}
      {turnOn.isError ? <p role="alert">Notices did not turn on. Try again.</p> : null}
    </main>
  );
}

interface ControlFacts {
  readonly publicKey: string | null | undefined;
  readonly isKeyLoaded: boolean;
  readonly state: Awaited<ReturnType<typeof readNoticeState>> | undefined;
  readonly isReady: boolean;
  readonly onTurnOn: (publicKey: string) => void;
}

function renderControl(facts: ControlFacts): ReactNode {
  if (facts.publicKey === null) {
    return <p>This nixie sends no notices, because it holds no web push keys.</p>;
  }

  if (facts.state === 'unsupported') {
    return <p>This browser cannot receive notices. Install nixie as an app, or use another one.</p>;
  }

  if (facts.state === 'denied') {
    return <p>This browser blocks notices from nixie. Allow them in its site settings.</p>;
  }

  if (facts.state === 'on') {
    return <p>Notices are on for this browser.</p>;
  }

  const publicKey = facts.publicKey;

  return (
    <button
      disabled={!facts.isReady || publicKey === undefined || facts.state === undefined}
      onClick={() => {
        if (publicKey !== undefined) {
          facts.onTurnOn(publicKey);
        }
      }}
      type="button"
    >
      Turn on notices
    </button>
  );
}
