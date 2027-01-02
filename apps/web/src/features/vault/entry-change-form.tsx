import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import type { OpenPress } from '../../system/act/open-presses.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { PasskeyWait } from './passkey-wait.tsx';
import type { VaultEntry, VaultGroup } from './types.ts';

export interface EntryChangeFormProps {
  readonly entry: VaultEntry;
  readonly groups: readonly VaultGroup[];
  readonly onChanged: () => void;
  readonly onClose: () => void;
}

// Moves an entry to another group, and replaces its password. The label, the username and the sites
// never change after the add.
export function EntryChangeForm(props: EntryChangeFormProps): ReactNode {
  const queryClient = useQueryClient();
  const entry = props.entry;

  // An open press holds the password, so a change of the form drops it.
  const [presses] = useState(() => new Map<string, OpenPress>());
  const press = usePress('vault.edit', entry, presses);
  const passwordInput = useRef<HTMLInputElement>(null);

  // null while you chose none, so a move made elsewhere shows
  const [chosen, setChosen] = useState<string | null>(null);
  const groupID = chosen ?? entry.groupID;

  // It reads the password as it sends, so none sits in the page's state or in a cache.
  const save = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const password = passwordInput.current?.value ?? '';

      const changes = {
        ...(groupID === entry.groupID ? {} : { groupID }),
        ...(password === '' ? {} : { password }),
      };

      if (Object.keys(changes).length > 0) {
        await runForValue(press, { entryID: entry.entryID, ...changes });
      }
    },
    onSuccess: () => {
      if (passwordInput.current !== null) {
        passwordInput.current.value = '';
      }

      setChosen(null);

      props.onChanged();
    },

    // Not awaited: the save would keep the password until the list had read itself again.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') });
    },
  });

  return (
    <ConfirmationDialog
      heading={`Edit ${entry.label ?? 'entry'}`}
      onDismiss={save.isPending ? null : props.onClose}
    >
      <form
        onChange={() => {
          presses.clear();
        }}
        aria-label={`Change ${entry.label ?? entry.entryID}`}
        className={css({
          display: 'grid',
          gridTemplateColumns: 'minmax(0,1fr)',
          gap: '3',
        })}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <label className={pageStyles.field}>
          Group{' '}
          <select
            className={pageStyles.select}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
            value={groupID}
          >
            {props.groups.map((group) => (
              <option key={group.groupID} value={group.groupID}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        {entry.kind === 'card' ? null : (
          <TextField
            label="New password"
            placeholder="Keep current password"
            hint="Only the saved copy changes."
            autoComplete="new-password"
            ref={passwordInput}
            type="password"
          />
        )}
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="medium"
            label="Save changes"
            disabled={save.isPending}
            type="submit"
          />
          <Pressable
            type="button"
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={save.isPending}
            onClick={props.onClose}
          />
        </div>
        <PasskeyWait press={press} />
        {save.isError ? (
          <p role="alert">{describePressError('Nothing changed.', save.error)}</p>
        ) : null}
      </form>
    </ConfirmationDialog>
  );
}
