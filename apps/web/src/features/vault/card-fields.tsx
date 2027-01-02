import type { InputOf } from '@heynixie/contract';
import { FieldGrid, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { GroupField } from './group-field.tsx';
import { readFieldText } from './read-field-text.ts';
import type { VaultGroup } from './types.ts';

interface CardFieldsProps {
  readonly groups: readonly VaultGroup[];

  // false while another kind of item shows, so the form sends without these
  readonly isShown: boolean;
}

// A payment card.
export function CardFields(props: CardFieldsProps): ReactNode {
  return (
    <>
      <FieldGrid>
        <TextField
          autoComplete="off"
          label="Card label"
          name="label"
          placeholder="Everyday card"
          required={props.isShown}
        />
        <TextField
          autoComplete="off"
          inputMode="numeric"
          label="Card number"
          name="number"
          required={props.isShown}
          type="password"
        />
        <TextField
          autoComplete="off"
          label="Expiry"
          name="expiry"
          placeholder="MM/YY"
          required={props.isShown}
        />
        <TextField
          autoComplete="off"
          inputMode="numeric"
          label="Security code"
          name="code"
          required={props.isShown}
          type="password"
        />
        <GroupField groups={props.groups} label="Card group" />
      </FieldGrid>
      <p>Your rules decide when nixie can use this card without asking.</p>
    </>
  );
}

export function readCard(fields: HTMLFieldSetElement | null): InputOf<'vault.add'> {
  const groupID = readFieldText(fields, 'group');

  return {
    kind: 'card',
    label: readFieldText(fields, 'label'),
    number: readFieldText(fields, 'number'),
    expiry: readFieldText(fields, 'expiry'),
    code: readFieldText(fields, 'code'),
    ...(groupID === '' ? {} : { groupID }),
  };
}
