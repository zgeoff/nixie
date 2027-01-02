import { ActionMenu, Notice, Pressable, Row, Stack } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ENTRY_SUBJECT_TYPE } from './constants.ts';
import { EntryChangeForm } from './entry-change-form.tsx';
import { EntryReveal } from './entry-reveal.tsx';
import { LockChangeStatus } from './lock-change-status.tsx';
import { RecoveryCode } from './recovery-code.tsx';
import type { VaultEntry, VaultGroup } from './types.ts';
import { useEntryLock } from './use-entry-lock.ts';

export interface EntryRowProps {
  readonly entry: VaultEntry;
  readonly groups: readonly VaultGroup[];
  readonly hidden: boolean;

  // False while the wallet is off. A card is then listed and has no buttons.
  readonly takesCards: boolean;
}

export function EntryRow(props: EntryRowProps): ReactNode {
  const entry = props.entry;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('vault.read-entries');

  // Drop a reveal, including an answer still on its way, without losing an open recovery code.
  const [revealed, setRevealed] = useState({ entry, revision: 0 });
  const [forget, setForget] = useState<'closed' | 'asking'>('closed');
  const [isEditing, setEditing] = useState(false);

  const hide = (): void => {
    setRevealed((value) => ({ entry, revision: value.revision + 1 }));
  };

  const lock = useEntryLock(entry, hide);

  if (entry !== revealed.entry) {
    setRevealed({ entry, revision: revealed.revision + 1 });
  }

  if (entry.isForgotten) {
    return (
      <Row
        aria-label={entry.shortID === null ? 'Forgotten entry' : `Forgotten entry ${entry.shortID}`}
        hidden={props.hidden}
        title="Forgotten entry"
      />
    );
  }

  const name = entry.label ?? 'An entry whose record is damaged';
  const facts = formatFacts(entry, props.groups);

  if (entry.kind === 'card' && !props.takesCards) {
    return <Row aria-label={name} facts={facts} hidden={props.hidden} title={name} />;
  }

  const hasLockStatus =
    lock.press.state === 'waiting-for-tap' ||
    lock.press.state === 'retrying' ||
    lock.change.isError;

  return (
    <Row
      aria-label={name}
      end={
        <>
          {props.hidden ? null : <EntryReveal entry={entry} key={revealed.revision} />}
          <Pressable
            disabled={lock.change.isPending}
            kind="plain"
            label={entry.isLocked ? 'Unlock' : 'Lock'}
            onClick={() => {
              lock.change.mutate();
            }}
            size="small"
          />
          <ActionMenu
            items={[
              {
                label: 'Edit',
                onSelect: () => {
                  hide();
                  setEditing(true);
                },
              },
              {
                label: 'Forget',
                disabled: isCatchingUp,
                onSelect: () => {
                  hide();
                  setForget('asking');
                },
              },
            ]}
            label={`Actions for ${name}`}
          />
          {isEditing ? (
            <EntryChangeForm
              entry={entry}
              groups={props.groups}
              onChanged={() => {
                hide();
                setEditing(false);
              }}
              onClose={() => {
                setEditing(false);
              }}
            />
          ) : null}
          {forget === 'asking' ? (
            <ForgetConfirmation
              label="Forget this entry"
              onClosed={() => {
                setForget('closed');
              }}
              onForgotten={() => {
                hide();

                void queryClient.invalidateQueries({
                  queryKey: buildOperationKey('vault.read-entries'),
                });
              }}
              question={
                entry.kind === 'card'
                  ? 'Forget this entry for good? nixie erases its card and its words.'
                  : "Forget this entry for good? nixie erases its password and its words, and signs its own browser out of the entry's sites."
              }
              shownBy="vault.read-entries"
              subject={{ type: ENTRY_SUBJECT_TYPE, id: entry.entryID }}
            />
          ) : null}
        </>
      }
      facts={facts}
      hidden={props.hidden}
      title={name}
    >
      {entry.warning === null && !hasLockStatus && lock.recoveryCode === null ? null : (
        <Stack gap="tight">
          {entry.warning === null ? null : (
            <div role="note">
              <Notice tone="yellow">Warning: {entry.warning}</Notice>
            </div>
          )}
          <LockChangeStatus error={lock.change.error} press={lock.press} />
          {lock.recoveryCode === null ? null : (
            <>
              <p>
                This was your first lock, so nixie set up your locks and asked for one tap to give
                that passkey a copy of the key. Locking asks for no tap from now on.
              </p>
              <RecoveryCode code={lock.recoveryCode} />
            </>
          )}
        </Stack>
      )}
    </Row>
  );
}

function formatFacts(entry: VaultEntry, groups: readonly VaultGroup[]): string {
  const group = groups.find((one) => one.groupID === entry.groupID);

  return [
    `Group ${group?.name ?? entry.groupID}`,
    ...(entry.isLocked ? ['Locked'] : []),
    ...(entry.isPending ? ['Pending, no sign-in yet'] : []),
    ...(entry.kind === 'card' ? ['Card'] : [entry.sites.join(', ')]),
    ...(entry.username === null ? [] : [entry.username]),
  ].join(' · ');
}
