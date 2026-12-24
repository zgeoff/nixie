import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { describeLockError } from './describe-lock-error.ts';
import { LockStepError } from './lock-step-error.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import type { ConfirmedCode, LockOpener, LockView, WaitForPress } from './types.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';
import { writePasskeyAdd } from './write-passkey-add.ts';
import { writePasskeyCopy } from './write-passkey-copy.ts';
import { writeRecoveryCode } from './write-recovery-code.ts';

// Sets up what lets your passkeys alone open a secret, and gives each passkey its copy of the key.
export function LockedSecretsPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const lock = useQuery(buildLockViewQuery(nixie));
  const listed = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);

  // the code sits in this page alone, and goes when you leave it
  const [recoveryCode, setRecoveryCode] = useState<ConfirmedCode | null>(null);

  const waitForPress: WaitForPress = () =>
    new Promise((resolve) => {
      // a function in state is called, so wrap it
      setOpenSheet(() => () => {
        setOpenSheet(null);
        resolve();
      });
    });

  // One change at a time, because each one opens the browser's passkey sheet.
  const change = useMutation({
    mutationFn: (run: () => Promise<ConfirmedCode | null>) => run(),
    gcTime: 0,
    onSuccess: (code) => {
      setRecoveryCode(code);

      if (code !== null) {
        // The page may have read a newer code of another tab since.
        queryClient.setQueryData(buildLockViewQuery(nixie).queryKey, (read) =>
          read?.lock?.publicKeyDigest === code.view.publicKeyDigest &&
          read.lock.recoveryVersion > code.view.recoveryVersion
            ? read
            : { lock: code.view },
        );
      }
    },
    onSettled: async () => {
      setOpenSheet(null);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: buildLockViewQuery(nixie).queryKey }),
        queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
      ]);
    },
  });

  const passkeys = (listed.data ?? [])
    .filter((passkey) => passkey.endedAtMs === null)
    .map((passkey, index) => ({
      passkeyID: passkey.passkeyID,
      name: passkey.label ?? `Passkey ${String(index + 1)}`,
    }));

  const failure = lock.error ?? listed.error;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Locked secrets</h1>
      <p>
        nixie can’t open a locked secret without your passkey, and neither can anyone who holds its
        disk. A backup made before you locked a secret can still open it, until nixie removes that
        backup. Change the password too if someone else may hold one.
      </p>
      {recoveryCode === null ? null : (
        <RecoveryCode
          code={recoveryCode.text}
          isReplaced={lock.data?.lock?.recoveryCopy !== recoveryCode.view.recoveryCopy}
        />
      )}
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
        <p role="alert">Your locks did not load. {describeCallError(failure)}</p>
      )}
      {lock.isPending || listed.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {lock.isSuccess && listed.isSuccess ? (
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
          <h2 className={pageStyles.subheading}>Another passkey</h2>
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
      ) : null}
    </main>
  );
}

interface RecoveryCodeProps {
  readonly code: string;

  // Whether another tab made a newer one, so that this one opens nothing.
  readonly isReplaced: boolean;
}

function RecoveryCode(props: RecoveryCodeProps): ReactNode {
  if (props.isReplaced) {
    return (
      <p role="alert">
        The recovery code that this page showed was replaced, so it opens nothing now. Use the newer
        one.
      </p>
    );
  }

  return (
    <section>
      <h2 className={pageStyles.subheading}>Your recovery code</h2>
      <p>
        Write it down now and keep it away from this device. nixie shows it once. If you lose every
        passkey and this code, whatever is locked stays locked for good.
      </p>
      <output aria-label="Recovery code">{props.code}</output>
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
        <label>
          Passkey{' '}
          <select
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
      {without.length === 0 && props.passkeys.length > 0 ? (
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
      <h2 className={pageStyles.subheading}>Recovery code</h2>
      <p>
        A new code replaces the one you have. A backup made before that still opens with the old
        one, until nixie removes that backup.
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
      <label>
        Recovery code{' '}
        <input
          autoCapitalize="characters"
          autoComplete="off"
          name="recovery-code"
          spellCheck={false}
        />
      </label>
      <button className={pageStyles.button} disabled={props.isPending} type="submit">
        Use the recovery code
      </button>
    </form>
  );
}
