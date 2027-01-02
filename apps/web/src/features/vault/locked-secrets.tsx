import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { describeLockError } from './describe-lock-error.ts';
import { LockStepError } from './lock-step-error.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import { RecoveryCode } from './recovery-code.tsx';
import type { LockOpener, LockView, VaultModuleOptions } from './types.ts';
import { useLockChange } from './use-lock-change.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';
import { writePasskeyAdd } from './write-passkey-add.ts';
import { writePasskeyCopy } from './write-passkey-copy.ts';
import { writeRecoveryCode } from './write-recovery-code.ts';

const subheading = css({
  textStyle: 'panelTitle',
  borderTopWidth: '1px',
  borderColor: 'border.hairline',
  paddingTop: '4',
});

// Sets up what lets your passkeys alone open a secret, and gives each passkey its copy of the key.
export function LockedSecrets(props: VaultModuleOptions): ReactNode {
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

  const hasPage = useWebModules().some(
    (module) => module.nav?.some((entry) => entry.to === props.passkeysPage) === true,
  );

  const passkeysPage = hasPage ? props.passkeysPage : undefined;
  const addLabel = passkeys.length === 0 ? 'Add a passkey' : 'Add another passkey';

  const canShare =
    lock.data?.lock?.copies.some((copy) =>
      passkeys.some((key) => key.passkeyID === copy.passkeyID),
    ) === true;

  const failure = lock.error ?? listed.error;

  return (
    <section aria-labelledby="locked-secrets-heading" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="locked-secrets-heading" tabIndex={-1}>
        Locked secrets
      </h2>
      <p>
        Choose Lock on an entry to protect it with your passkey. Without it, neither nixie nor
        anyone who holds its disk can open a locked secret.
      </p>
      <p className={pageStyles.muted}>
        A backup made before you locked a secret can still open it. Delete older backups. Change the
        password too if someone else may hold one.
      </p>
      {recoveryCode === null ? null : <RecoveryCode code={recoveryCode} />}
      {change.isError ? <p role="alert">{describeLockError(change.error)}</p> : null}
      {change.isPending && openSheet === null ? (
        <p role="status">Waiting for your passkey…</p>
      ) : null}
      {openSheet === null ? null : (
        <div>
          <Pressable kind="pink" size="medium" label="Use your passkey" onClick={openSheet} />
        </div>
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
          <h3 className={subheading}>Passkeys</h3>
          {passkeysPage === undefined ? null : (
            <div className={pageStyles.actions}>
              <Link className={pageStyles.sectionLink} to={passkeysPage}>
                Manage passkeys
              </Link>
              {lock.data.lock === null ? null : (
                <p className={pageStyles.muted}>
                  A new sign-in passkey needs access here to open locked entries.
                </p>
              )}
            </div>
          )}
          {canShare ? (
            <p>
              Use a passkey that opens your locked entries to add another. If your browser supports
              it, the new passkey gets access in the same step.
            </p>
          ) : null}
          {canShare || passkeysPage === undefined ? (
            <div className={pageStyles.actions}>
              <Pressable
                kind={passkeys.length === 0 ? 'sky' : 'plain'}
                size="medium"
                label={canShare ? 'Add a passkey for Vault' : addLabel}
                disabled={change.isPending}
                onClick={() => {
                  change.mutate(async () => {
                    await (passkeys.length === 0
                      ? nixie.passkeys.request()
                      : writePasskeyAdd(nixie, waitForPress));

                    return null;
                  });
                }}
              />
            </div>
          ) : null}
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

const lockForm = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  alignItems: 'flex-end',
  padding: '3',
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
  '& > label, & > [data-field]': { flex: '1 1 15rem' },
  '& > p': { flexBasis: 'full' },
});

function SetUp(props: SetUpProps): ReactNode {
  const [chosen, setChosen] = useState<string | null>(null);

  const selected =
    props.passkeys.find((passkey) => passkey.passkeyID === chosen) ?? props.passkeys.at(-1);

  if (selected === undefined) {
    return <p>Add a passkey first. It is what will open your locked secrets.</p>;
  }

  return (
    <form
      aria-label="Set up locks"
      className={lockForm}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSetUp(selected.passkeyID);
      }}
    >
      <p>
        Set up locks with{' '}
        {props.passkeys.length === 1 ? <strong>{selected.name}</strong> : 'a passkey'}. Have
        somewhere safe to write down the recovery code.
      </p>
      {props.passkeys.length > 1 ? (
        <label className={pageStyles.field}>
          Passkey{' '}
          <select
            className={pageStyles.select}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
            value={selected.passkeyID}
          >
            {props.passkeys.map((passkey) => (
              <option key={passkey.passkeyID} value={passkey.passkeyID}>
                {passkey.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Pressable
        kind="sky"
        size="medium"
        label="Set up locks"
        disabled={props.isPending}
        type="submit"
      />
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
      <p className={css({ textStyle: 'panelTitle' })}>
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
      <h3 className={subheading}>Recovery code</h3>
      <p>
        A new code replaces the one you have. A backup made before that still opens with the old
        one. Delete older backups.
      </p>
      {holderIDs.size === 0 ? (
        <p id="vault-recovery-help" className={pageStyles.muted}>
          {props.passkeys.length === 0
            ? 'Add a passkey, then give it access with your current recovery code.'
            : 'Use your current recovery code to give a passkey access first.'}
        </p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          kind="plain"
          size="medium"
          label="Make a new recovery code"
          aria-describedby={holderIDs.size === 0 ? 'vault-recovery-help' : undefined}
          disabled={props.isPending || holderIDs.size === 0}
          onClick={() => {
            props.onReplaceCode(view);
          }}
        />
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
      className={lockForm}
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
        <Pressable
          kind="plain"
          size="medium"
          label="Use a passkey that does"
          disabled={props.isPending}
          onClick={() => {
            props.onCopy({ kind: 'passkey' });
          }}
        />
      ) : null}
      <TextField
        label="Recovery code"
        placeholder="Paste your recovery code"
        autoCapitalize="characters"
        autoComplete="off"
        name="recovery-code"
        spellCheck={false}
      />
      <Pressable
        kind="plain"
        size="medium"
        label="Use the recovery code"
        disabled={props.isPending}
        type="submit"
      />
    </form>
  );
}
