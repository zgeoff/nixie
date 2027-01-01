import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { VaultEntry, VaultGroup } from './types.ts';

export interface VaultGroupsProps {
  readonly groups: readonly VaultGroup[];
  readonly entries: readonly VaultEntry[];
}

// The groups that entries sit in and that your rules name. A sign-up that names none goes to the
// default one.
export function VaultGroups(props: VaultGroupsProps): ReactNode {
  const queryClient = useQueryClient();
  const add = usePress('vault.add-group', props.groups);
  const remove = usePress('vault.remove-group', props.groups);
  const setDefault = usePress('vault.set-default-group', props.groups);
  const [name, setName] = useState('');

  const change = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') }),
  });

  return (
    <section aria-labelledby="vault-groups-heading" className={pageStyles.stack}>
      <h2 className={pageStyles.subheading} id="vault-groups-heading" tabIndex={-1}>
        Groups
      </h2>
      <ul aria-label="Groups" className={pageStyles.list}>
        {props.groups.map((group) => (
          <li aria-label={group.name} className={pageStyles.row} key={group.groupID}>
            <div className={pageStyles.rowHeader}>
              <strong>{group.name}</strong>
              <span className={pageStyles.muted}>{formatGroup(group, props.entries)}</span>
            </div>
            {group.isDefault ? null : (
              <div className={pageStyles.actions}>
                <button
                  className={pageStyles.button}
                  disabled={change.isPending}
                  onClick={() => {
                    change.mutate(() => runOperation(setDefault, { groupID: group.groupID }));
                  }}
                  type="button"
                >
                  Make default
                </button>
                <button
                  className={pageStyles.button}
                  disabled={change.isPending}
                  onClick={() => {
                    change.mutate(() => runOperation(remove, { groupID: group.groupID }));
                  }}
                  type="button"
                >
                  Remove
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        aria-label="Add a group"
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          change.mutate(async () => {
            await runOperation(add, { name });

            setName('');
          });
        }}
      >
        <TextField
          label="Name of the new group"
          placeholder="Subscriptions"
          disabled={change.isPending}
          onChange={(event) => {
            setName(event.target.value);
          }}
          value={name}
        />
        <button
          className={pageStyles.button}
          disabled={change.isPending || name === ''}
          type="submit"
        >
          Add group
        </button>
      </form>
      {change.isError ? (
        <p role="alert">{describePressError('Nothing changed.', change.error)}</p>
      ) : null}
    </section>
  );
}

// Counts a forgotten entry too, because it keeps its group from being removed.
function formatGroup(group: VaultGroup, entries: readonly VaultEntry[]): string {
  const count = entries.filter((entry) => entry.groupID === group.groupID).length;
  const held = count === 1 ? '1 entry' : `${String(count)} entries`;

  return group.isDefault ? `Default · ${held}` : held;
}
