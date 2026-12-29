import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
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
    <li aria-label={name} className={pageStyles.row}>
      <strong>{name}</strong>
      <span className={pageStyles.muted}>{session.isThisOne ? 'This browser' : kind}</span>
      {session.isThisOne ? (
        <span className={pageStyles.muted}>
          {[
            'To sign it out, press Sign out in the page header or its Menu.',
            ...listSentences(props),
          ].join(' ')}
        </span>
      ) : null}
      {session.isThisOne || isOpen ? null : (
        <div className={pageStyles.actions}>
          <button
            aria-label={`Sign out ${name}`}
            className={pageStyles.button}
            onClick={() => {
              setOpen(true);
            }}
            type="button"
          >
            Sign out
          </button>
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
