import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { collectEndedSessions } from './collect-ended-sessions.ts';
import { describeSignOut } from './describe-sign-out.ts';
import type { Session } from './types.ts';

export interface BrowserRowProps {
  readonly session: Session;
  readonly sessions: readonly Session[];

  // the name to show for each session, by its ID
  readonly names: ReadonlyMap<string, string>;
  readonly onSignedOut: (ended: readonly (string | null)[]) => void;
}

// One signed-in browser, which you can sign out here unless it is the one in use.
export function BrowserRow(props: BrowserRowProps): ReactNode {
  const session = props.session;
  const name = getName(props.names, session);
  const kind = session.sessionKind === 'screen' ? 'Screen' : 'Browser';
  const [confirmation, setConfirmation] = useState<'closed' | 'open' | 'cancelled'>('closed');

  const state = match(session.lock)
    .with('open', () => kind)
    .with('by-user', () => `${kind} · Locked manually`)
    .with('idle', () => `${kind} · Locked automatically`)
    .exhaustive();

  return (
    <li
      aria-label={name}
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '2',
        paddingTop: '3',
        minWidth: '0',
        '&[data-current=false]': {
          paddingBottom: '3',
          borderBottomWidth: '1px',
          borderColor: 'border.hairline',
        },
      })}
      data-current={session.isThisOne}
    >
      <div className={css({ display: 'flex', alignItems: 'center', gap: '3' })}>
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
        <div className={css({ flex: '1', minWidth: '0' })}>
          <strong className={css({ textStyle: 'panelTitle' })}>{name}</strong>
          <p className={css({ textStyle: 'noteStrong' })}>
            {session.isThisOne ? 'This browser' : state}
          </p>
        </div>
        {session.isThisOne || confirmation === 'open' ? null : (
          <div className={css({ flexShrink: 0 })}>
            <Pressable
              autoFocus={confirmation === 'cancelled'}
              aria-label={`Sign out ${name}`}
              kind="plain"
              size="small"
              onClick={() => {
                setConfirmation('open');
              }}
              label="Sign out"
            />
          </div>
        )}
      </div>
      <p
        className={css({
          paddingInlineStart: { md: '54px' },
          textStyle: 'note',
          color: 'text.muted',
        })}
      >
        {session.isThisOne ? (
          <>
            Signed in <ShownTime atMs={session.createdAtMs} />
          </>
        ) : (
          <>
            Last used <ShownTime atMs={session.lastUsedAtMs} />
          </>
        )}
      </p>
      {session.isThisOne ? (
        <>
          <p
            className={css({
              maxWidth: '64ch',
              textStyle: 'note',
              paddingInlineStart: { md: '54px' },
            })}
          >
            {[
              'Open the controls at the top of the page and press Sign out.',
              ...listSentences(props),
            ].join(' ')}
          </p>
          <Ground />
        </>
      ) : null}
      {confirmation === 'open' ? (
        <SignOutConfirmation {...props} name={name} onClose={setConfirmation} />
      ) : null}
    </li>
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
  readonly onClose: (state: 'closed' | 'cancelled') => void;
}

function SignOutConfirmation(props: SignOutConfirmationProps): ReactNode {
  const session = props.session;
  const queryClient = useQueryClient();
  const press = usePress('devices.revoke', session.sessionID);

  const signOut = useMutation({
    mutationFn: () => runForValue(press, { sessionID: session.sessionID }),
    onSuccess: (value) => {
      props.onSignedOut(value.ended);
      props.onClose('closed');
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list') }),
  });

  return (
    <>
      <div aria-label={`Sign out ${props.name}`} className={pageStyles.stack} role="group">
        {listSentences(props).map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
        <div className={pageStyles.confirmation}>
          <span>Sign out “{props.name}”?</span>
          <ConfirmButtons
            disabled={signOut.isPending}
            pending={signOut.isPending}
            confirmLabel="Sign it out"
            cancelLabel="Keep it signed in"
            onConfirm={() => {
              signOut.mutate();
            }}
            onCancel={() => {
              props.onClose('cancelled');
            }}
          />
        </div>
      </div>
      <PressWait press={press} />
      {signOut.isError ? (
        <p role="alert">{describePressError('It was not signed out.', signOut.error)}</p>
      ) : null}
    </>
  );
}
