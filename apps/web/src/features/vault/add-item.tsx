import { FormDialog, Notice, Pressable, SegmentedControl, Stack } from '@heynixie/design-system';
import type { ReactNode, RefObject } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { AccountFields, readAccount } from './account-fields.tsx';
import { CardFields, readCard } from './card-fields.tsx';
import { pickCardIssue } from './pick-card-issue.ts';
import type { VaultGroup } from './types.ts';
import { useEntryAdd } from './use-entry-add.ts';

interface AddItemProps {
  readonly groups: readonly VaultGroup[];
  readonly takesCards: boolean;
}

type Item = 'account' | 'card';

export function AddItem(props: AddItemProps): ReactNode {
  const [item, setItem] = useState<Item | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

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
        ref={addButton}
        onClick={() => {
          setItem('account');
        }}
      />
      {item === null ? null : (
        <AddItemDialog
          {...props}
          addButton={addButton}
          item={item}
          onClose={close}
          onItem={setItem}
        />
      )}
    </>
  );
}

interface AddItemDialogProps extends AddItemProps {
  // takes the focus back when a link opened the dialog, which leaves no button to return to
  readonly addButton: RefObject<HTMLButtonElement | null>;
  readonly item: Item;
  readonly onItem: (item: Item) => void;
  readonly onClose: () => void;
}

const options = [
  { label: 'Account', value: 'account' },
  { label: 'Card', value: 'card' },
] as const;

function AddItemDialog(props: AddItemDialogProps): ReactNode {
  const account = useEntryAdd(readAccount);
  const card = useEntryAdd(readCard);
  const isCard = props.takesCards && props.item === 'card';
  const shown = isCard ? card : account;
  const add = shown.add;
  const cardIssue = isCard ? pickCardIssue(card.add.error) : null;
  const noun = isCard ? 'card' : 'entry';

  return (
    <FormDialog
      canSubmit={!add.isPending}
      cancelLabel="Close"
      heading="Add an item"
      isPending={add.isPending && shown.press.openSheet === null}
      onClose={props.onClose}
      returnFocusTo={props.addButton}
      onSubmit={() => {
        add.mutate();
      }}
      status={
        <>
          <PressWait press={shown.press} />
          <PressError
            error={cardIssue === null ? add.error : null}
          >{`The ${noun} was not added.`}</PressError>
          {add.isSuccess ? <p role="status">The {noun} is added.</p> : null}
          {add.data?.warning === undefined ? null : (
            <div role="alert">
              <Notice tone="yellow">Warning: {add.data.warning}</Notice>
            </div>
          )}
        </>
      }
      submitLabel={`Add ${noun}`}
    >
      {props.takesCards ? (
        <SegmentedControl<Item>
          isDisabled={add.isPending}
          label="Item type"
          onChange={props.onItem}
          options={options}
          value={props.item}
        />
      ) : null}
      <fieldset
        aria-label="Account"
        hidden={isCard}
        onChange={account.onChange}
        ref={account.fields}
      >
        <Stack key={account.round}>
          <AccountFields groups={props.groups} isShown={!isCard} />
        </Stack>
      </fieldset>
      {props.takesCards ? (
        <fieldset aria-label="Card" hidden={!isCard} onChange={card.onChange} ref={card.fields}>
          <Stack key={card.round}>
            <CardFields groups={props.groups} isShown={isCard} issue={cardIssue} />
          </Stack>
        </fieldset>
      ) : null}
    </FormDialog>
  );
}
