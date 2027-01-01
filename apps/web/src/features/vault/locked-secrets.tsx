import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { describeLockError } from './describe-lock-error.ts';
import { LockStepError } from './lock-step-error.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import { RecoveryCode } from './recovery-code.tsx';
import type { LockOpener, LockView } from './types.ts';
import { useLockChange } from './use-lock-change.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';
import { writePasskeyAdd } from './write-passkey-add.ts';
import { writePasskeyCopy } from './write-passkey-copy.ts';
import { writeRecoveryCode } from './write-recovery-code.ts';

// Sets up what lets your passkeys alone open a secret, and gives each passkey its copy of the key.
export function LockedSecrets(): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildLockViewQuery(nixie));
  const listed = useQuery(buildPasskeysQuery(nixie));
  const lockChange = useLockChange();
  const change = lockChange.change;
  const waitForPress = lockChange.waitForPress;
  const openSheet = lockChange.openSheet;
  const recoveryCode = lockChange.recoveryCode;

  const passkeys = (listed.data ?? [])
    .filter((passkey) => passkey.endedAtMs === null)
    .map((passkey, index) => ({
      passkeyID: passkey.passkeyID,
      name: passkey.label ?? `Passkey ${String(index + 1)}`,
    }));

  const failure = lock.error ?? listed.error;

  return (
    <section aria-labelledby="locked-secrets-heading" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="locked-secrets-heading" tabIndex={-1}>
        Locked secrets
      </h2>
      <p>
        nixie can’t open a locked secret without your passkey, and neither can anyone who holds its
        disk. A backup made before you locked a secret can still open it. Delete older backups.
        Change the password too if someone else may hold one.
      </p>
      {recoveryCode === null ? null : <RecoveryCode code={recoveryCode} />}
      {change.isError ? <p role="alert">{describeLockError(change.error)}</p> : null}
      {change.isPending && openSheet === null ? (
        <p role="status">Waiting for your passkey…</p>
      ) : null}
      {openSheet === null ? null : (
        <button className={pageStyles.button} onClick={openSheet} type="button">
          Use your passkey
        </button>
      )}
      {failure === null ? null : (
        <p role="alert">Your locks did not load. {describeRequestError(failure)}</p>
      )}
      {lock.isPending || listed.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {lock.data === undefined || listed.data === undefined ? null : (
        <>
          {lock.data.lock === null ? (
            <SetUp
              isPending={change.isPending}
              onSetUp={(passkeyID) => {
                change.mutate(() => writeLockSetUp(nixie, passkeyID, waitForPress));
              }}
              passkeys={passkeys}
            />
          ) : (
            <Holders
              isCurrent={lock.isSuccess && listed.isSuccess}
              isPending={change.isPending}
              onCopy={(view, passkeyID, opener) => {
                change.mutate(async () => {
                  await writePasskeyCopy(nixie, { view, passkeyID, opener }, waitForPress);

                  return null;
                });
              }}
              onWrongCode={() => {
                change.mutate(() =>
                  Promise.reject(
                    new LockStepError(
                      'That is no recovery code. It has 52 letters and digits, in groups of 4.',
                    ),
                  ),
                );
              }}
              onReplaceCode={(view) => {
                change.mutate(() => writeRecoveryCode(nixie, view, waitForPress));
              }}
              passkeys={passkeys}
              view={lock.data.lock}
            />
          )}
          <h3 className={pageStyles.subheading}>Another passkey</h3>
          <p>A passkey on a second device keeps your secrets open when you lose the first.</p>
          <div className={pageStyles.actions}>
            <button
              className={pageStyles.button}
              disabled={change.isPending}
              onClick={() => {
                change.mutate(async () => {
                  await (passkeys.length === 0
                    ? nixie.passkeys.request()
                    : writePasskeyAdd(nixie, waitForPress));

                  return null;
                });
              }}
              type="button"
            >
              Add another passkey
            </button>
          </div>
        </>
      )}
    </section>
  );
}

interface ShownPasskey {
  readonly passkeyID: string;
  readonly name: string;
}

interface SetUpProps {
  readonly passkeys: readonly ShownPasskey[];
  readonly isPending: boolean;
  readonly onSetUp: (passkeyID: string) => void;
}

function SetUp(props: SetUpProps): ReactNode {
  const [chosen, setChosen] = useState<string | null>(null);
  const passkeyID = chosen ?? props.passkeys.at(-1)?.passkeyID;

  if (passkeyID === undefined) {
    return <p>Add a passkey first. It is what will open your locked secrets.</p>;
  }

  return (
    <form
      aria-label="Set up locks"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSetUp(passkeyID);
      }}
    >
      {props.passkeys.length > 1 ? (
        <label className={pageStyles.field}>
          Passkey{' '}
          <select
            className={pageStyles.select}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
            value={passkeyID}
          >
            {props.passkeys.map((passkey) => (
              <option key={passkey.passkeyID} value={passkey.passkeyID}>
                {passkey.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button className={pageStyles.button} disabled={props.isPending} type="submit">
        Set up locks
      </button>
    </form>
  );
}

interface HoldersProps {
  readonly view: LockView;
  readonly passkeys: readonly ShownPasskey[];

  // false once a later read failed, so the passkeys and copies may be old
  readonly isCurrent: boolean;
  readonly isPending: boolean;
  readonly onCopy: (view: LockView, passkeyID: string, opener: LockOpener) => void;
  readonly onWrongCode: () => void;
  readonly onReplaceCode: (view: LockView) => void;
}

function Holders(props: HoldersProps): ReactNode {
  const view = props.view;

  const holderIDs = new Set(view.copies.map((copy) => copy.passkeyID));

  const without = props.passkeys.filter((passkey) => !holderIDs.has(passkey.passkeyID));

  return (
    <>
      <p>
        {view.locked === 1 ? '1 secret is locked.' : `${String(view.locked)} secrets are locked.`}
      </p>
      {props.isCurrent && without.length === 0 && props.passkeys.length > 0 ? (
        <p>Every passkey opens your locked secrets.</p>
      ) : null}
      {without.map((passkey) => (
        <CopyForm
          hasHolder={holderIDs.size > 0}
          isPending={props.isPending}
          key={passkey.passkeyID}
          name={passkey.name}
          onCopy={(opener) => {
            props.onCopy(view, passkey.passkeyID, opener);
          }}
          onWrongCode={props.onWrongCode}
        />
      ))}
      <h3 className={pageStyles.subheading}>Recovery code</h3>
      <p>
        A new code replaces the one you have. A backup made before that still opens with the old
        one. Delete older backups.
      </p>
      <div className={pageStyles.actions}>
        <button
          className={pageStyles.button}
          disabled={props.isPending || holderIDs.size === 0}
          onClick={() => {
            props.onReplaceCode(view);
          }}
          type="button"
        >
          Make a new recovery code
        </button>
      </div>
    </>
  );
}

interface CopyFormProps {
  readonly name: string;

  // Whether another passkey opens the locks, and so could give this one its copy.
  readonly hasHolder: boolean;
  readonly isPending: boolean;
  readonly onCopy: (opener: LockOpener) => void;
  readonly onWrongCode: () => void;
}

function CopyForm(props: CopyFormProps): ReactNode {
  return (
    <form
      aria-label={`Let ${props.name} open locked secrets`}
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();

        // read once and emptied at once, so the code sits in no state
        const field = event.currentTarget.elements.namedItem('recovery-code');
        const typed = field instanceof HTMLInputElement ? field.value : '';
        const code = parseRecoveryCode(typed);

        if (code === null) {
          props.onWrongCode();

          return;
        }

        event.currentTarget.reset();
        props.onCopy({ kind: 'recovery-code', code });
      }}
    >
      <p>{props.name} opens no locked secret yet.</p>
      {props.hasHolder ? (
        <button
          className={pageStyles.button}
          disabled={props.isPending}
          onClick={() => {
            props.onCopy({ kind: 'passkey' });
          }}
          type="button"
        >
          Use a passkey that does
        </button>
      ) : null}
      <TextField
        label="Recovery code"
        placeholder="Paste your recovery code"
        autoCapitalize="characters"
        autoComplete="off"
        name="recovery-code"
        spellCheck={false}
      />
      <button className={pageStyles.button} disabled={props.isPending} type="submit">
        Use the recovery code
      </button>
    </form>
  );
}
