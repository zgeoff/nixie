import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
      <p>
        Use groups in your rules. New entries go into the default group unless you choose another.
      </p>
      <ul aria-label="Groups" className={pageStyles.list}>
        {props.groups.map((group) => {
          const count = props.entries.filter((entry) => entry.groupID === group.groupID).length;

          return (
            <li
              aria-label={group.name}
              className={css({
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '3',
                paddingBlock: '3',
                borderBottomWidth: '1px',
                borderColor: 'border.hairline',
              })}
              key={group.groupID}
            >
              <div className={css({ display: 'grid', gap: '1', minWidth: '0' })}>
                <strong className={css({ textStyle: 'panelTitle' })}>{group.name}</strong>
                <span className={pageStyles.muted}>{formatGroup(group, count)}</span>
              </div>
              {group.isDefault ? null : (
                <div className={pageStyles.actions}>
                  <Pressable
                    kind="plain"
                    size="small"
                    label="Make default"
                    disabled={change.isPending}
                    onClick={() => {
                      change.mutate(() => runOperation(setDefault, { groupID: group.groupID }));
                    }}
                  />
                  <Pressable
                    kind="plain"
                    size="small"
                    label="Remove"
                    disabled={change.isPending || count > 0}
                    aria-describedby={count > 0 ? 'vault-group-removal' : undefined}
                    onClick={() => {
                      change.mutate(() => runOperation(remove, { groupID: group.groupID }));
                    }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p id="vault-group-removal" className={pageStyles.muted}>
        You can remove an empty group once another group is the default. Forgotten entries still
        count.
      </p>
      <form
        aria-label="Add a group"
        className={css({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '3',
          '& > [data-field]': { flex: '1 1 16rem' },
        })}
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
          placeholder="subscriptions"
          hint="Use 1 to 32 lowercase letters, digits or hyphens."
          autoCapitalize="none"
          spellCheck={false}
          disabled={change.isPending}
          onChange={(event) => {
            setName(event.target.value);
          }}
          value={name}
        />
        <Pressable
          kind="sky"
          size="medium"
          label="Add group"
          disabled={change.isPending || name === ''}
          type="submit"
        />
      </form>
      {change.isError ? (
        <p role="alert">{describePressError('Nothing changed.', change.error)}</p>
      ) : null}
    </section>
  );
}

function formatGroup(group: VaultGroup, count: number): string {
  const held = count === 1 ? '1 entry' : `${String(count)} entries`;

  return group.isDefault ? `Default · ${held}` : held;
}
