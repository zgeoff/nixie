import { ConfirmDialog, Pressable, Row, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { RequestSignOutContext } from '../../system/session/request-sign-out-context.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { collectEndedSessions } from './collect-ended-sessions.ts';
import { describeSignOut } from './describe-sign-out.ts';
import { TapStatus } from './tap-status.tsx';
import type { Session } from './types.ts';

export interface BrowserRowProps {
  readonly session: Session;
  readonly sessions: readonly Session[];

  // the name to show for each session, by its ID
  readonly names: ReadonlyMap<string, string>;
  readonly onSignedOut: (ended: readonly (string | null)[]) => void;
}

export function BrowserRow(props: BrowserRowProps): ReactNode {
  const session = props.session;
  const name = getName(props.names, session);
  const kind = session.sessionKind === 'screen' ? 'Screen' : 'Browser';
  const [confirming, setConfirming] = useState(false);
  const request = use(RequestSignOutContext);
  const consequences = session.isThisOne ? listSentences(props) : [];

  const start = session.isThisOne
    ? request
    : () => {
        setConfirming(true);
      };

  const state = match(session.lock)
    .with('open', () => kind)
    .with('by-user', () => `${kind} · Locked manually`)
    .with('idle', () => `${kind} · Locked automatically`)
    .exhaustive();

  return (
    <Row
      aria-label={name}
      end={
        <>
          {start === null ? null : (
            <Pressable
              aria-haspopup="dialog"
              aria-label={session.isThisOne ? 'Sign out this browser' : `Sign out ${name}`}
              kind="plain"
              label="Sign out"
              onClick={start}
              size="small"
            />
          )}
          {confirming ? (
            <SignOutConfirmation
              {...props}
              name={name}
              onClose={() => {
                setConfirming(false);
              }}
            />
          ) : null}
        </>
      }
      facts={
        session.isThisOne ? (
          <>
            This browser · Signed in <ShownTime atMs={session.createdAtMs} />
          </>
        ) : (
          <>
            {state} · Last used <ShownTime atMs={session.lastUsedAtMs} />
          </>
        )
      }
      lead={<BrowserPicture session={session} />}
      title={name}
    >
      {consequences.length === 0 ? null : (
        <Stack gap="tight">
          {consequences.map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </Stack>
      )}
    </Row>
  );
}

function getName(names: ReadonlyMap<string, string>, session: Session): string {
  return names.get(session.sessionID) ?? session.sessionID;
}

// What signing this browser out ends beside it.
function listSentences(
  props: Pick<BrowserRowProps, 'names' | 'session' | 'sessions'>,
): readonly string[] {
  const found = collectEndedSessions(props.sessions, props.session.sessionID);

  const collectNames = (ended: readonly Session[]): readonly string[] =>
    ended.filter((other) => !other.isThisOne).map((other) => getName(props.names, other));

  const pickEndsThisOne = () => {
    if (found.ends.some((other) => other.isThisOne)) {
      return 'yes';
    }

    return found.mayEnd.some((other) => other.isThisOne) ? 'maybe' : 'no';
  };

  return describeSignOut({
    ends: collectNames(found.ends),
    mayEnd: collectNames(found.mayEnd),
    endsThisOne: pickEndsThisOne(),
  });
}

interface SignOutConfirmationProps extends BrowserRowProps {
  readonly name: string;
  readonly onClose: () => void;
}

function SignOutConfirmation(props: SignOutConfirmationProps): ReactNode {
  const session = props.session;
  const queryClient = useQueryClient();
  const press = usePress('devices.revoke', session.sessionID);

  const signOut = useMutation({
    mutationFn: () => runForValue(press, { sessionID: session.sessionID }),
    onSuccess: (value) => {
      props.onSignedOut(value.ended);
      props.onClose();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list') }),
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep it signed in"
      confirmLabel="Sign it out"
      heading={`Sign out ${props.name}?`}
      isDisabled={signOut.isPending}
      isPending={signOut.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        signOut.mutate();
      }}
      status={
        <TapStatus error={signOut.error} press={press}>
          It was not signed out.
        </TapStatus>
      }
    >
      {listSentences(props).map((sentence) => (
        <p key={sentence}>{sentence}</p>
      ))}
    </ConfirmDialog>
  );
}

function BrowserPicture(props: Pick<BrowserRowProps, 'session'>): ReactNode {
  const session = props.session;

  return (
    <svg
      aria-hidden="true"
      width="42"
      height="36"
      viewBox="0 0 42 36"
      fill="none"
      className={css({
        flexShrink: 0,
        '&[data-current=true]': { color: 'text.onBright', transform: 'rotate(-5deg)' },
      })}
      data-current={session.isThisOne}
    >
      <rect
        x="2"
        y="3"
        width="38"
        height="26"
        rx="5"
        className={css({
          fill: session.isThisOne ? 'bright.sky' : 'bg.slip',
          stroke: session.isThisOne ? 'border.block' : 'currentColor',
        })}
        strokeWidth="1.8"
      />
      <path
        d={session.sessionKind === 'screen' ? 'M21 29v5m-9 0h18' : 'M2 11h38M7 7h1m3 0h1'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {session.isThisOne ? (
        <path
          d="m16 20 3.5 3.5 7-7"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </svg>
  );
}
