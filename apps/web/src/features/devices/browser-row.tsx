import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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

// One signed-in browser, which you can rename, and sign out unless it is the one in use.
export function BrowserRow(props: BrowserRowProps): ReactNode {
  const session = props.session;
  const name = getName(props.names, session);
  const [open, setOpen] = useState<'rename' | 'sign-out' | null>(null);

  const close = (): void => {
    setOpen(null);
  };

  return (
    <li aria-label={name} className={pageStyles.row}>
      <strong>{name}</strong>
      <BrowserFacts names={props.names} session={session} sessions={props.sessions} />
      {session.isThisOne ? (
        <span className={pageStyles.muted}>
          To sign this browser out, press Sign out at the top. The browsers you signed in from it
          stay signed in.
        </span>
      ) : null}
      {open === null ? (
        <div className={pageStyles.actions}>
          <button
            aria-label={`Rename ${name}`}
            className={pageStyles.button}
            onClick={() => {
              setOpen('rename');
            }}
            type="button"
          >
            Rename
          </button>
          {session.isThisOne ? null : (
            <button
              aria-label={`Sign out ${name}`}
              className={pageStyles.button}
              onClick={() => {
                setOpen('sign-out');
              }}
              type="button"
            >
              Sign out
            </button>
          )}
        </div>
      ) : null}
      {open === 'rename' ? <RenameForm name={name} onClose={close} session={session} /> : null}
      {open === 'sign-out' ? <SignOutConfirmation {...props} name={name} onClose={close} /> : null}
    </li>
  );
}

function getName(names: ReadonlyMap<string, string>, session: Session): string {
  return names.get(session.sessionID) ?? session.sessionID;
}

function BrowserFacts(props: Pick<BrowserRowProps, 'names' | 'session' | 'sessions'>): ReactNode {
  const session = props.session;
  const own = props.sessions.find((other) => other.isThisOne);
  const maker = props.sessions.find((other) => other.sessionID === session.issuedOn);
  const makerName = maker === undefined ? undefined : getName(props.names, maker);

  return (
    <span className={pageStyles.muted}>
      {session.isThisOne ? 'This browser · ' : null}
      {own !== undefined && own.sessionKind !== session.sessionKind
        ? `${session.sessionKind} · `
        : null}
      {session.lock === 'open' ? null : 'Locked · '}
      Last used <ShownTime atMs={session.lastUsedAtMs} />
      {session.issuedOn === null
        ? null
        : ` · Signed in from ${makerName ?? 'a browser that is signed out now'}`}
    </span>
  );
}

interface OpenedRowProps {
  readonly session: Session;
  readonly name: string;
  readonly onClose: () => void;
}

function RenameForm(props: OpenedRowProps): ReactNode {
  const session = props.session;
  const queryClient = useQueryClient();
  const press = usePress('devices.rename', session);
  const [deviceName, setDeviceName] = useState(session.deviceName ?? '');

  const rename = useMutation({
    mutationFn: (typed: string) =>
      runOperation(press, { sessionID: session.sessionID, deviceName: typed }),
    onSuccess: props.onClose,
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list') }),
  });

  return (
    <>
      <form
        aria-label={`Rename ${props.name}`}
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          const typed = deviceName.trim();

          if (typed !== '') {
            rename.mutate(typed);
          }
        }}
      >
        <label>
          New name{' '}
          <input
            autoComplete="off"
            maxLength={100}
            onChange={(event) => {
              setDeviceName(event.target.value);
            }}
            required
            value={deviceName}
          />
        </label>
        <button className={pageStyles.button} disabled={rename.isPending} type="submit">
          Save
        </button>
        <button
          className={pageStyles.button}
          disabled={rename.isPending}
          onClick={props.onClose}
          type="button"
        >
          Cancel
        </button>
      </form>
      <PressWait press={press} />
      {rename.isError ? (
        <p role="alert">{describePressError('The name did not change.', rename.error)}</p>
      ) : null}
    </>
  );
}

function SignOutConfirmation(
  props: OpenedRowProps & Pick<BrowserRowProps, 'names' | 'onSignedOut' | 'sessions'>,
): ReactNode {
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

  const found = collectEndedSessions(props.sessions, session.sessionID);

  const collectNames = (ended: readonly Session[]): readonly string[] =>
    ended.filter((other) => !other.isThisOne).map((other) => getName(props.names, other));

  const pickEndsThisOne = () => {
    if (found.ends.some((other) => other.isThisOne)) {
      return 'yes';
    }

    return found.mayEnd.some((other) => other.isThisOne) ? 'maybe' : 'no';
  };

  const sentences = describeSignOut({
    ends: collectNames(found.ends),
    mayEnd: collectNames(found.mayEnd),
    endsThisOne: pickEndsThisOne(),
  });

  return (
    <>
      <div aria-label={`Sign out ${props.name}`} className={pageStyles.stack} role="group">
        {sentences.map((sentence) => (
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
