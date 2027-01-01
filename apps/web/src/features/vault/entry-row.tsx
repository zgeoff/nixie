import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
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
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '3',
  '& > div:first-child': {
    display: 'grid',
    gap: '1',
    flex: '1 1 15rem',
    minWidth: '0',
  },
  '& > div:last-child': {
    columnGap: '12px',
    '& > button:last-child': { marginInline: '0', marginBlock: '0' },
  },
});

export function EntryRow(props: EntryRowProps): ReactNode {
  const entry = props.entry;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('vault.read-entries');

  // What a reveal showed sits here alone. Hide, any change of the entry and leaving the page drop it.
  const [shown, setShown] = useState<string | null>(null);
  const [forget, setForget] = useState<'closed' | 'asking' | 'kept'>('closed');
  const [isEditing, setEditing] = useState(false);

  if (props.hidden && shown !== null) {
    setShown(null);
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
    setShown(null);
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
        <div className={pageStyles.actions}>
          <EntryReveal entry={entry} onShown={setShown} shown={shown} />
          <EntryLock entry={entry} onChanged={hide} />
          <TextAction
            size="medium"
            aria-label={isEditing ? `Close editor for ${name}` : `Edit ${name}`}
            aria-expanded={isEditing}
            onClick={() => {
              setEditing(!isEditing);
            }}
          >
            {isEditing ? 'Close' : 'Edit'}
          </TextAction>
        </div>
      </div>
      <div hidden={!isEditing}>
        <div
          className={css({
            backgroundColor: 'bg.slip',
            borderRadius: 'panelField',
            display: 'flex',
            flexDirection: 'column',
            padding: '3',
            gap: '3',
            '& :is(input, select)': { backgroundColor: 'bg.card' },
          })}
        >
          <EntryChangeForm entry={entry} groups={props.groups} onChanged={hide} />
          {forget === 'asking' ? null : (
            <button
              autoFocus={forget === 'kept'}
              className={pageStyles.button}
              disabled={isCatchingUp}
              onClick={() => {
                setForget('asking');
              }}
              type="button"
            >
              Forget
            </button>
          )}
          {forget === 'asking' ? (
            <ForgetConfirmation
              label="Forget this entry"
              onClosed={() => {
                setForget('kept');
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
        </div>
      </div>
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
