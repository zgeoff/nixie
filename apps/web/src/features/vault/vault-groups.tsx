import {
  ActionMenu,
  ConfirmDialog,
  ErrorNote,
  FormDialog,
  List,
  Note,
  Pressable,
  Row,
  Section,
  TextField,
} from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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
  const heading = useRef<HTMLHeadingElement>(null);

  // the group you made the default here, until the list shows it
  const madeDefault = useRef<string | null>(null);

  // The default group has no menu, so the menu that made it the default goes, and the focus with it.
  useEffect(() => {
    const current = props.groups.find((group) => group.isDefault);

    if (current !== undefined && current.groupID === madeDefault.current) {
      madeDefault.current = null;

      if (document.activeElement === document.body) {
        heading.current?.focus();
      }
    }
  }, [props.groups]);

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

  const problem = <PressError error={change.error}>Nothing changed.</PressError>;

  return (
    <Section
      actions={
        <Pressable
          aria-haspopup="dialog"
          disabled={change.isPending}
          kind="plain"
          label="Add a group"
          onClick={() => {
            change.reset();

            setDialog('add');
          }}
          size="small"
        />
      }
      id="vault-groups-heading"
      ref={heading}
      tabIndex={-1}
      title="Groups"
    >
      <p>
        Use groups in your rules. New entries go into the default group unless you choose another.
      </p>
      <List aria-label="Groups" density="compact">
        {props.groups.map((group) => {
          const count = props.entries.filter((entry) => entry.groupID === group.groupID).length;

          return (
            <Row
              aria-label={group.name}
              end={
                group.isDefault ? null : (
                  <ActionMenu
                    items={[
                      {
                        label: 'Make default',
                        disabled: change.isPending,
                        onSelect: () => {
                          madeDefault.current = group.groupID;

                          change.mutate(
                            () => runOperation(setDefault, { groupID: group.groupID }),
                            {
                              onError: () => {
                                madeDefault.current = null;
                              },
                            },
                          );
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
                    label={`Actions for ${group.name}`}
                  />
                )
              }
              facts={formatGroup(group, count)}
              key={group.groupID}
              title={group.name}
            />
          );
        })}
      </List>
      <Note>
        You can remove an empty group once another group is the default. Forgotten entries still
        count.
      </Note>
      {dialog === null ? (
        <>
          <PressWait press={setDefault} />
          {problem}
        </>
      ) : null}
      {removing === null ? null : (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove group"
          heading="Remove this group?"
          isDisabled={!canRemove || change.isPending}
          isPending={change.isPending && remove.openSheet === null}
          onCancel={close}
          onConfirm={() => {
            change.mutate(() => runOperation(remove, { groupID: removing.groupID }));
          }}
          status={
            <>
              <PressWait press={remove} />
              {problem}
              {!canRemove && !change.isError ? (
                <ErrorNote>This group changed. Check its entries and default status.</ErrorNote>
              ) : null}
            </>
          }
        >
          <p>{removing.name}</p>
        </ConfirmDialog>
      )}
      {dialog === 'add' ? (
        <FormDialog
          canSubmit={!change.isPending && name !== ''}
          heading="Add a group"
          isPending={change.isPending && add.openSheet === null}
          onClose={close}
          onSubmit={() => {
            change.mutate(() => runOperation(add, { name }));
          }}
          status={
            <>
              <PressWait press={add} />
              {problem}
            </>
          }
          submitLabel="Add group"
        >
          <TextField
            autoCapitalize="none"
            data-dialog-focus=""
            disabled={change.isPending}
            hint="Use 1 to 32 lowercase letters, digits or hyphens."
            label="Name of the new group"
            onChange={(event) => {
              setName(event.target.value);
            }}
            placeholder="subscriptions"
            spellCheck={false}
            value={name}
          />
        </FormDialog>
      ) : null}
    </Section>
  );
}

function formatGroup(group: VaultGroup, count: number): string {
  const held = count === 1 ? '1 entry' : `${String(count)} entries`;

  return group.isDefault ? `Default · ${held}` : held;
}
