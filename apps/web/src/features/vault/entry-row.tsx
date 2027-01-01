import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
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

  // False while the wallet is off. A card is then listed and has no buttons.
  readonly takesCards: boolean;
}

export function EntryRow(props: EntryRowProps): ReactNode {
  const entry = props.entry;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('vault.read-entries');

  // What a reveal showed sits here alone. Hide, any change of the entry and leaving the page drop it.
  const [shown, setShown] = useState<string | null>(null);
  const [isForgetting, setForgetting] = useState(false);

  if (entry.isForgotten) {
    return (
      <li
        aria-label={entry.shortID === null ? 'Forgotten entry' : `Forgotten entry ${entry.shortID}`}
        className={pageStyles.row}
      >
        <strong>Forgotten entry</strong>
      </li>
    );
  }

  const name = entry.label ?? 'An entry whose record is damaged';

  if (entry.kind === 'card' && !props.takesCards) {
    return (
      <li aria-label={name} className={pageStyles.row}>
        <strong>{name}</strong>
        <span className={pageStyles.muted}>{formatFacts(entry, props.groups)}</span>
      </li>
    );
  }

  const hide = (): void => {
    setShown(null);
  };

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={pageStyles.rowHeader}>
        <strong className={css({ textStyle: 'panelTitle' })}>{name}</strong>
        <span className={pageStyles.muted}>{formatFacts(entry, props.groups)}</span>
      </div>
      {entry.warning === null ? null : <p role="note">Warning: {entry.warning}</p>}
      <div className={pageStyles.actions}>
        <EntryReveal entry={entry} onShown={setShown} shown={shown} />
        <EntryLock entry={entry} onChanged={hide} />
        {isForgetting ? null : (
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetting(true);
            }}
            type="button"
          >
            Forget
          </button>
        )}
      </div>
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this entry"
          onClosed={() => {
            setForgetting(false);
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
      <EntryChangeForm entry={entry} groups={props.groups} onChanged={hide} />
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
