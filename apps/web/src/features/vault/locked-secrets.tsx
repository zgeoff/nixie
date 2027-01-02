import {
  Inline,
  ListHeading,
  Loading,
  Notice,
  Pressable,
  Section,
  Select,
  Stack,
} from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildPasskeysQuery } from '../../system/passkeys/build-passkeys-query.ts';
import { writePasskeyAdd } from '../../system/passkeys/write-passkey-add.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildLockViewQuery } from './build-lock-view-query.ts';
import { LockChangeStatus } from './lock-change-status.tsx';
import { openKeyCopier } from './open-key-copier.ts';
import { PasskeyAccessForm } from './passkey-access-form.tsx';
import { PasskeyNextStep } from './passkey-next-step.tsx';
import { readPasskeyNote } from './read-passkey-note.tsx';
import { RecoveryCode } from './recovery-code.tsx';
import type { NamedPasskey, VaultModuleOptions } from './types.ts';
import { useLockChange } from './use-lock-change.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';
import { writeRecoveryCode } from './write-recovery-code.ts';

// Sets up what lets your passkeys alone open a secret, and gives each passkey its copy of the key.
export function LockedSecrets(props: VaultModuleOptions): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildLockViewQuery(nixie));
  const listed = useQuery(buildPasskeysQuery(nixie));
  const lockChange = useLockChange();
  const change = lockChange.change;
  const view = lock.data?.lock ?? null;

  const passkeys = (listed.data ?? [])
    .filter((passkey) => passkey.endedAtMs === null)
    .map((passkey, index) => ({
      passkeyID: passkey.passkeyID,
      name: passkey.label ?? `Passkey ${String(index + 1)}`,
    }));

  const without = passkeys.filter(
    (passkey) => view?.copies.some((copy) => copy.passkeyID === passkey.passkeyID) === false,
  );

  const hasPage = useWebModules().some(
    (module) => module.nav?.some((entry) => entry.to === props.passkeysPage) === true,
  );

  const passkeysPage = hasPage ? props.passkeysPage : undefined;
  const canShare = view !== null && without.length < passkeys.length;
  const isOpenedByNone = view?.copies.length === 0;
  const addLabel = passkeys.length === 0 ? 'Add a passkey' : 'Add another passkey';

  const addPasskey = (): void => {
    change.mutate(async () => {
      await (passkeys.length === 0
        ? nixie.passkeys.request()
        : nixie.passkeys.request({
            code: null,
            label: null,
            addWithPasskey: (label, waitForPress) =>
              writePasskeyAdd(nixie, { label, waitForPress, openKeyCopier }),
            readNextStep: async (passkeyID, onDone) => {
              const step = await toSettledResult(readPasskeyNote(nixie, passkeyID));

              return step.status === 'fulfilled' ? (
                step.value
              ) : (
                <PasskeyNextStep onDone={onDone} passkeyID={passkeyID} />
              );
            },
          }));

      return null;
    });
  };

  return (
    <Section id="locked-secrets-heading" tabIndex={-1} title="Locked secrets">
      <p>
        Choose Lock on an entry to protect it with your passkey. Without it, neither nixie nor
        anyone who holds its disk can open a locked secret.
      </p>
      <Notice tone="plain">
        A backup made before you locked a secret can still open it. Delete older backups. Change the
        password too if someone else may hold one.
      </Notice>
      {lockChange.recoveryCode === null ? null : <RecoveryCode code={lockChange.recoveryCode} />}
      <ReadProblem read={lock}>Your locks did not load.</ReadProblem>
      <ReadProblem read={listed}>Your passkeys did not load.</ReadProblem>
      {lock.isPending || listed.isPending ? <Loading>Loading your locks…</Loading> : null}
      {lock.data === undefined || listed.data === undefined ? null : (
        <>
          {view === null ? (
            <SetUp
              isPending={change.isPending}
              onSetUp={(passkeyID) => {
                change.mutate(() => writeLockSetUp(nixie, passkeyID, lockChange.waitForPress));
              }}
              passkeys={passkeys}
            />
          ) : (
            <p>
              <strong>
                {view.locked === 1
                  ? '1 secret is locked.'
                  : `${String(view.locked)} secrets are locked.`}
              </strong>
            </p>
          )}
          <ListHeading level={3} size="group" title="Passkeys" />
          {canShare && without.length === 0 && lock.isSuccess && listed.isSuccess ? (
            <p>Every passkey opens your locked secrets.</p>
          ) : null}
          {view === null
            ? null
            : without.map((passkey) => (
                <PasskeyAccessForm
                  key={passkey.passkeyID}
                  lockChange={lockChange}
                  passkey={passkey}
                  view={view}
                />
              ))}
          {canShare ? (
            <p>
              Use a passkey that opens your locked entries to add another. If your browser supports
              it, the new passkey gets access in the same step.
            </p>
          ) : null}
          <Inline>
            {canShare || passkeysPage === undefined ? (
              <Pressable
                disabled={change.isPending}
                kind={passkeys.length === 0 ? 'sky' : 'plain'}
                label={canShare ? 'Add a passkey for Vault' : addLabel}
                onClick={addPasskey}
                size="medium"
              />
            ) : null}
            {passkeysPage === undefined ? null : (
              <PressLink kind="plain" label="Manage passkeys" size="medium" to={passkeysPage} />
            )}
          </Inline>
          <LockChangeStatus error={change.error} press={lockChange.press} />
          {view === null ? null : (
            <>
              <ListHeading level={3} size="group" title="Recovery code" />
              <p>
                A new code replaces the one you have. A backup made before that still opens with the
                old one. Delete older backups.
              </p>
              {isOpenedByNone ? (
                <p id="vault-recovery-help">
                  {passkeys.length === 0
                    ? 'Add a passkey, then give it access with your current recovery code.'
                    : 'Use your current recovery code to give a passkey access first.'}
                </p>
              ) : null}
              <div>
                <Pressable
                  aria-describedby={isOpenedByNone ? 'vault-recovery-help' : undefined}
                  disabled={change.isPending || isOpenedByNone}
                  kind="plain"
                  label="Make a new recovery code"
                  onClick={() => {
                    change.mutate(() => writeRecoveryCode(nixie, view, lockChange.waitForPress));
                  }}
                  size="medium"
                />
              </div>
            </>
          )}
        </>
      )}
    </Section>
  );
}

interface SetUpProps {
  readonly passkeys: readonly NamedPasskey[];
  readonly isPending: boolean;
  readonly onSetUp: (passkeyID: string) => void;
}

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
      onSubmit={(event) => {
        event.preventDefault();
        props.onSetUp(selected.passkeyID);
      }}
    >
      <Stack>
        <p>
          Set up locks with{' '}
          {props.passkeys.length === 1 ? <strong>{selected.name}</strong> : 'a passkey'}. Have
          somewhere safe to write down the recovery code.
        </p>
        {props.passkeys.length > 1 ? (
          <Select
            label="Passkey"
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
          </Select>
        ) : null}
        <div>
          <Pressable
            disabled={props.isPending}
            kind="sky"
            label="Set up locks"
            size="medium"
            type="submit"
          />
        </div>
      </Stack>
    </form>
  );
}
