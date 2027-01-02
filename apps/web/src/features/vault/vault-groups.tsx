import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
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
  const [dialog, setDialog] = useState<'add' | VaultGroup | null>(null);
  const removing = dialog === null || dialog === 'add' ? null : dialog;

  const canRemove =
    removing !== null &&
    props.groups.some((group) => group.groupID === removing.groupID && !group.isDefault) &&
    !props.entries.some((entry) => entry.groupID === removing.groupID);

  const change = useMutation({
    onSuccess: () => {
      setDialog(null);
      setName('');
    },
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('vault.read-entries') }),
  });

  const close = () => {
    change.reset();

    setDialog(null);
    setName('');
  };

  const problem = change.isError ? (
    <p role="alert">{describePressError('Nothing changed.', change.error)}</p>
  ) : null;

  return (
    <section aria-labelledby="vault-groups-heading" className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading} id="vault-groups-heading" tabIndex={-1}>
          Groups
        </h2>
        <Pressable
          kind="plain"
          size="small"
          label="Add a group"
          aria-haspopup="dialog"
          disabled={change.isPending}
          onClick={() => {
            change.reset();

            setDialog('add');
          }}
        />
      </div>
      <p>
        Use groups in your rules. New entries go into the default group unless you choose another.
      </p>
      <ul aria-label="Groups" className={pageStyles.list}>
        {props.groups.map((group) => {
          const count = props.entries.filter((entry) => entry.groupID === group.groupID).length;

          return (
            <li aria-label={group.name} className={pageStyles.row} key={group.groupID}>
              <div className={pageStyles.rowHeader}>
                <div className={css({ display: 'grid', gap: '1', minWidth: '0' })}>
                  <strong className={css({ textStyle: 'panelTitle' })}>{group.name}</strong>
                  <span className={pageStyles.muted}>{formatGroup(group, count)}</span>
                </div>
                {group.isDefault ? null : (
                  <ActionMenu
                    label={`Actions for ${group.name}`}
                    items={[
                      {
                        label: 'Make default',
                        disabled: change.isPending,
                        onSelect: () => {
                          change.mutate(() => runOperation(setDefault, { groupID: group.groupID }));
                        },
                      },
                      {
                        label: 'Remove',
                        disabled: change.isPending || count > 0,
                        onSelect: () => {
                          change.reset();

                          setDialog(group);
                        },
                      },
                    ]}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p id="vault-group-removal" className={pageStyles.muted}>
        You can remove an empty group once another group is the default. Forgotten entries still
        count.
      </p>
      {dialog === null ? problem : null}
      {removing === null ? null : (
        <ConfirmationDialog
          heading="Remove this group?"
          onDismiss={change.isPending ? null : close}
        >
          <p>{removing.name}</p>
          {problem}
          {!canRemove && !change.isError ? (
            <p role="alert">This group changed. Check its entries and default status.</p>
          ) : null}
          <ConfirmButtons
            cancelLabel="Keep"
            confirmLabel="Remove group"
            disabled={!canRemove || change.isPending}
            pending={change.isPending}
            onCancel={close}
            onConfirm={() => {
              change.mutate(() => runOperation(remove, { groupID: removing.groupID }));
            }}
          />
        </ConfirmationDialog>
      )}
      {dialog === 'add' ? (
        <ConfirmationDialog heading="Add a group" onDismiss={change.isPending ? null : close}>
          <form
            aria-label="Add a group"
            className={pageStyles.stack}
            onSubmit={(event) => {
              event.preventDefault();

              if (!change.isPending && name !== '') {
                change.mutate(() => runOperation(add, { name }));
              }
            }}
          >
            <TextField
              data-dialog-focus=""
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
            <div className={pageStyles.actions}>
              <Pressable
                kind="sky"
                size="medium"
                label="Add group"
                disabled={change.isPending || name === ''}
                type="submit"
              />
              <Pressable
                kind="plain"
                size="medium"
                label="Cancel"
                disabled={change.isPending}
                onClick={close}
                type="button"
              />
            </div>
            {problem}
          </form>
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}

function formatGroup(group: VaultGroup, count: number): string {
  const held = count === 1 ? '1 entry' : `${String(count)} entries`;

  return group.isDefault ? `Default · ${held}` : held;
}
