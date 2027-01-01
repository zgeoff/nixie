import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CurrentCall } from './current-call.tsx';
import { DoNotDisturbSwitch } from './do-not-disturb-switch.tsx';
import { KeySection } from './key-section.tsx';
import { OtherCall } from './other-call.tsx';
import { RingingCall } from './ringing-call.tsx';
import type { CallSession } from './session/create-call-session.ts';
import { RING_OVER } from './session/describe-start-error.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';
import { SettingsForm } from './settings-form.tsx';
import type { CallsRead } from './types.ts';

export interface CallsPageProps {
  // the ring that the page was opened for, or null
  readonly ring: string | null;
}

export function CallsPage(props: CallsPageProps): ReactNode {
  const nixie = useNixieClient();
  const input = props.ring === null ? {} : { callID: props.ring };
  const read = useQuery(buildOperationQuery(nixie, 'calls.read', input));
  const calls = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Calls</h1>
      {read.isPending ? <p className={pageStyles.muted}>Loading your calls…</p> : null}
      {read.isError ? (
        <p role="alert">
          Your calls did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {calls === undefined ? null : <LoadedCalls read={calls} ring={props.ring} />}
    </main>
  );
}

interface LoadedCallsProps extends CallsPageProps {
  readonly read: CallsRead;
}

function LoadedCalls(props: LoadedCallsProps): ReactNode {
  const read = props.read;
  const session = useCallSession();
  const isIdle = useCallSnapshot(session).phase === 'idle';

  if (!read.isConnected && isIdle) {
    return <KeySection read={read} />;
  }

  return (
    <>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          paddingBlock: '16px',
          borderBlockWidth: '1px',
          borderColor: 'border.hairline',
        })}
      >
        <CallPanel read={read} ring={props.ring} session={session} />
        <DoNotDisturbSwitch settings={read.settings} />
      </div>
      <SettingsForm
        key={JSON.stringify({ ...read.settings, doNotDisturb: null })}
        settings={read.settings}
        voices={read.voices}
      />
      <KeySection read={read} />
    </>
  );
}

interface CallPanelProps extends LoadedCallsProps {
  readonly session: CallSession;
}

function CallPanel(props: CallPanelProps): ReactNode {
  const session = props.session;
  const read = props.read;
  const snapshot = useCallSnapshot(session);
  const [handledRing, setHandledRing] = useState<string | null>(null);
  const ring = props.ring === handledRing ? null : props.ring;

  if (snapshot.phase !== 'idle') {
    return (
      <CurrentCall
        onDismiss={() => {
          // One whose answer failed another way, such as on a blocked microphone, still rings.
          if (snapshot.phase === 'ended' || snapshot.refusal === RING_OVER) {
            setHandledRing(props.ring);
          }

          session.dismiss();
        }}
        session={session}
      />
    );
  }

  if (ring !== null) {
    return (
      <RingingCall
        asked={read.asked}
        callID={ring}
        onAnswer={() => {
          void session.answer(ring);
        }}
        onDismiss={() => {
          setHandledRing(ring);
        }}
        running={read.call}
      />
    );
  }

  if (read.call !== null && read.call.state !== 'ringing') {
    return <OtherCall call={read.call} />;
  }

  return (
    <Pressable
      kind="sky"
      size="medium"
      icon="call"
      label="Start a call"
      onClick={() => {
        void session.start();
      }}
    />
  );
}
