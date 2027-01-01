import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
  const [isOpen, setOpen] = useState(false);

  return (
    <li
      aria-label={name}
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) auto',
        columnGap: '3',
        rowGap: '1',
        paddingBlock: '4',
        borderBottomWidth: '1px',
        alignItems: 'center',
        '& > :is([role=group],p)': { gridColumn: '1 / -1' },
      })}
    >
      <strong
        className={css({
          textStyle: 'panelTitle',
          display: 'flex',
          alignItems: 'center',
          gap: '3',
          minWidth: '0',
        })}
      >
        <svg
          aria-hidden="true"
          width="42"
          height="36"
          viewBox="0 0 42 36"
          fill="none"
          className={css({ flexShrink: '0' })}
        >
          <rect x="2" y="3" width="38" height="26" rx="5" stroke="currentColor" strokeWidth="1.8" />
          {session.sessionKind === 'screen' ? (
            <path
              d="M21 29v5m-9 0h18"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M2 11h38M7 7h1m3 0h1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          )}
          {session.isThisOne ? (
            <rect
              x="9"
              y="17"
              width="24"
              height="6"
              rx="3"
              className={css({ fill: 'bright.sky' })}
            />
          ) : null}
        </svg>
        {name}
      </strong>
      <span className={css({ gridColumn: '1', textStyle: 'note', color: 'text.muted' })}>
        {session.isThisOne ? 'This browser' : kind}
      </span>
      {session.isThisOne ? (
        <span
          className={css({
            gridColumn: '1 / -1',
            color: 'text.muted',
            textStyle: 'note',
            maxWidth: '64ch',
          })}
        >
          {[
            'Open the controls at the top of the page and press Sign out.',
            ...listSentences(props),
          ].join(' ')}
        </span>
      ) : null}
      {session.isThisOne || isOpen ? null : (
        <div className={css({ gridColumn: '2', gridRow: '1 / 3' })}>
          <Pressable
            aria-label={`Sign out ${name}`}
            kind="plain"
            size="small"
            onClick={() => {
              setOpen(true);
            }}
            label="Sign out"
          />
        </div>
      )}
      {isOpen ? (
        <SignOutConfirmation
          {...props}
          name={name}
          onClose={() => {
            setOpen(false);
          }}
        />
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
    <>
      <div aria-label={`Sign out ${props.name}`} className={pageStyles.stack} role="group">
        {listSentences(props).map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
        <div className={pageStyles.confirmation}>
          <span>Sign out “{props.name}”?</span>
          <button
            disabled={signOut.isPending}
            onClick={() => {
              signOut.mutate();
            }}
            type="button"
          >
            Sign it out
          </button>
          <button disabled={signOut.isPending} onClick={props.onClose} type="button">
            Keep it signed in
          </button>
        </div>
      </div>
      <PressWait press={press} />
      {signOut.isError ? (
        <p role="alert">{describePressError('It was not signed out.', signOut.error)}</p>
      ) : null}
    </>
  );
}
