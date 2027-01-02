import { useIsMutating } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { AddCardForm } from './add-card-form.tsx';
import { AddEntryForm } from './add-entry-form.tsx';
import type { VaultGroup } from './types.ts';
import { ADD_ITEM_KEY } from './use-entry-add.ts';

interface AddItemProps {
  readonly groups: readonly VaultGroup[];
  readonly takesCards: boolean;
}

type Item = 'account' | 'card';

const options = [
  { label: 'Account', value: 'account' },
  { label: 'Card', value: 'card' },
] as const;

export function AddItem(props: AddItemProps): ReactNode {
  const [item, setItem] = useState<Item | null>(null);
  const pending = useIsMutating({ mutationKey: ADD_ITEM_KEY }) > 0;
  const card = props.takesCards && item === 'card';

  useEffect(() => {
    const openLinkedForm = () => {
      if (globalThis.location.hash === '#vault-add-heading') {
        setItem('account');
      }

      if (globalThis.location.hash === '#vault-add-card-heading' && props.takesCards) {
        setItem('card');
      }
    };

    openLinkedForm();

    globalThis.addEventListener('hashchange', openLinkedForm);

    return () => {
      globalThis.removeEventListener('hashchange', openLinkedForm);
    };
  }, [props.takesCards]);

  const close = () => {
    setItem(null);

    if (['#vault-add-heading', '#vault-add-card-heading'].includes(globalThis.location.hash)) {
      globalThis.history.replaceState(
        globalThis.history.state,
        '',
        globalThis.location.pathname + globalThis.location.search,
      );
    }
  };

  return (
    <>
      <Pressable
        label="Add an item"
        icon="add"
        kind="sky"
        size="medium"
        aria-haspopup="dialog"
        onClick={() => {
          setItem('account');
        }}
      />
      {item === null ? null : (
        <ConfirmationDialog heading="Add an item" size="form" onDismiss={pending ? null : close}>
          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              gap: '2',
              alignItems: 'center',
              justifyContent: 'space-between',
            })}
          >
            {props.takesCards ? (
              <fieldset disabled={pending}>
                <SegmentedControl<Item>
                  label="Item type"
                  options={options}
                  value={item}
                  onChange={setItem}
                />
              </fieldset>
            ) : null}
            <Pressable label="Close" size="small" kind="plain" disabled={pending} onClick={close} />
          </div>
          {/* Keep the inputs in their own forms while switching. Closing discards both drafts. */}
          <div hidden={card}>
            <AddEntryForm groups={props.groups} />
          </div>
          {props.takesCards ? (
            <div hidden={!card}>
              <AddCardForm groups={props.groups} />
            </div>
          ) : null}
        </ConfirmationDialog>
      )}
    </>
  );
}
