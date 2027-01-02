import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { EditButton } from '../../system/design/edit-button/edit-button.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ENTRY_SUBJECT_TYPE } from './constants.ts';
import { EntryChangeForm } from './entry-change-form.tsx';
import { EntryLock } from './entry-lock.tsx';
import { EntryReveal } from './entry-reveal.tsx';
import type { VaultEntry, VaultGroup } from './types.ts';

export interface EntryRowProps {
  readonly entry: VaultEntry;
  readonly groups: readonly VaultGroup[];
  readonly hidden: boolean;

  // False while the wallet is off. A card is then listed and has no buttons.
  readonly takesCards: boolean;
}

const row = css({
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  minWidth: '0',
  paddingBlock: '3',
  overflowWrap: 'anywhere',
  '& > :not(:first-child)': { marginTop: '3' },
});

const summary = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr) auto', md: 'minmax(0,1fr) auto auto' },
  alignItems: 'center',
  gap: '2',
  '& > div:first-child': { display: 'grid', gap: '1', minWidth: '0' },
});

const tools = css({
  gridRow: { base: '2', md: '1' },
  gridColumn: { base: '1 / -1', md: '2' },
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  flexWrap: 'wrap',
  minWidth: '0',
});

export function EntryRow(props: EntryRowProps): ReactNode {
  const entry = props.entry;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('vault.read-entries');

  // Drop a reveal, including an answer still on its way, without losing an open recovery code.
  const [revealed, setRevealed] = useState({ entry, revision: 0 });
  const [forget, setForget] = useState<'closed' | 'asking'>('closed');
  const [isEditing, setEditing] = useState(false);

  if (entry !== revealed.entry) {
    setRevealed({ entry, revision: revealed.revision + 1 });
  }

  if (entry.isForgotten) {
    return (
      <li
        aria-label={entry.shortID === null ? 'Forgotten entry' : `Forgotten entry ${entry.shortID}`}
        className={row}
        hidden={props.hidden}
      >
        <strong>Forgotten entry</strong>
      </li>
    );
  }

  const name = entry.label ?? 'An entry whose record is damaged';

  if (entry.kind === 'card' && !props.takesCards) {
    return (
      <li aria-label={name} className={row} hidden={props.hidden}>
        <strong>{name}</strong>
        <div>
          <span className={pageStyles.muted}>{formatFacts(entry, props.groups)}</span>
        </div>
      </li>
    );
  }

  const hide = (): void => {
    setRevealed((value) => ({ entry, revision: value.revision + 1 }));
  };

  return (
    <li aria-label={name} className={row} hidden={props.hidden}>
      <div className={summary}>
        <div>
          <strong className={css({ textStyle: 'panelTitle' })}>{name}</strong>
          <span className={pageStyles.muted}>{formatFacts(entry, props.groups)}</span>
          {entry.warning === null ? null : (
            <p role="note" className={css({ textStyle: 'noteStrong' })}>
              Warning: {entry.warning}
            </p>
          )}
        </div>
        <div className={tools}>
          {props.hidden ? null : <EntryReveal key={revealed.revision} entry={entry} />}
          <EntryLock entry={entry} onChanged={hide} />
          <EditButton
            label={`Edit ${name}`}
            onClick={() => {
              hide();
              setEditing(true);
            }}
          />
        </div>
        <ActionMenu
          label={`Actions for ${name}`}
          items={[
            {
              label: 'Forget',
              disabled: isCatchingUp,
              onSelect: () => {
                hide();
                setForget('asking');
              },
            },
          ]}
        />
      </div>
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
    </li>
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
