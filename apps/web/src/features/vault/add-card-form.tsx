import type { InputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { entryForm } from './entry-form.ts';
import { GroupField } from './group-field.tsx';
import { PasskeyWait } from './passkey-wait.tsx';
import { readFormText } from './read-form-text.ts';
import type { VaultGroup } from './types.ts';
import { useEntryAdd } from './use-entry-add.ts';

export interface AddCardFormProps {
  readonly groups: readonly VaultGroup[];
}

// Adds a payment card.
export function AddCardForm(props: AddCardFormProps): ReactNode {
  const entryAdd = useEntryAdd(readCardEntry);
  const form = entryAdd.form;
  const press = entryAdd.press;
  const add = entryAdd.add;

  return (
    <form
      onChange={entryAdd.onChange}
      aria-label="Add a card"
      className={entryForm}
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
      ref={form}
    >
      <TextField
        label="Card label"
        hint="Choose a name you’ll recognise without the card number."
        placeholder="Everyday card"
        autoComplete="off"
        name="label"
        required
      />
      <TextField
        label="Card number"
        autoComplete="off"
        inputMode="numeric"
        name="number"
        required
        type="password"
      />
      <TextField
        label="Expiry, such as 12/30"
        placeholder="MM/YY"
        autoComplete="off"
        name="expiry"
        required
      />
      <TextField
        label="Security code"
        autoComplete="off"
        name="code"
        required
        type="password"
        inputMode="numeric"
      />
      <GroupField groups={props.groups} label="Card group" />
      <p className={pageStyles.muted}>
        Set a spending limit on the card at your bank. nixie pays with the card whenever your rules
        allow it.
      </p>
      <div>
        <Pressable
          label="Add card"
          size="medium"
          kind="sky"
          disabled={add.isPending}
          type="submit"
        />
      </div>
      <PasskeyWait press={press} />
      {add.isError ? (
        <p role="alert">{describePressError('The card was not added.', add.error)}</p>
      ) : null}
      {add.isSuccess ? <p role="status">The card is added.</p> : null}
    </form>
  );
}

function readCardEntry(form: HTMLFormElement | null): InputOf<'vault.add'> {
  const groupID = readFormText(form, 'group');

  return {
    kind: 'card',
    label: readFormText(form, 'label'),
    number: readFormText(form, 'number'),
    expiry: readFormText(form, 'expiry'),
    code: readFormText(form, 'code'),
    ...(groupID === '' ? {} : { groupID }),
  };
}
