import type { InputOf } from '@heynixie/contract';
import { FieldGrid, TextField, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { GroupField } from './group-field.tsx';
import { readFieldText } from './read-field-text.ts';
import type { VaultGroup } from './types.ts';

interface AccountFieldsProps {
  readonly groups: readonly VaultGroup[];

  // false while another kind of item shows, so the form sends without these
  readonly isShown: boolean;
}

// The password of an account.
export function AccountFields(props: AccountFieldsProps): ReactNode {
  const [isAssistantMade, setAssistantMade] = useState(false);

  return (
    <>
      <FieldGrid>
        <TextField
          autoComplete="off"
          data-dialog-focus=""
          label="Label"
          name="label"
          placeholder="Garden forum"
          required={props.isShown}
        />
        <TextField
          autoCapitalize="none"
          autoComplete="off"
          hint="Only the HTTPS origin is saved."
          inputMode="url"
          label="Site"
          name="site"
          placeholder="https://forum.example.org"
          required={props.isShown}
          spellCheck={false}
        />
        <TextField
          autoComplete="off"
          label="Username"
          name="username"
          placeholder="name@example.org"
        />
        <TextField
          autoComplete="new-password"
          label="Password"
          name="password"
          required={props.isShown}
          type="password"
        />
        <GroupField groups={props.groups} label="Group" />
      </FieldGrid>
      <TickRow
        isTicked={isAssistantMade}
        label="The assistant made this account"
        onTick={setAssistantMade}
      />
    </>
  );
}

export function readAccount(fields: HTMLFieldSetElement | null): InputOf<'vault.add'> {
  const groupID = readFieldText(fields, 'group');
  const username = readFieldText(fields, 'username');
  const site = readFieldText(fields, 'site');

  return {
    kind: 'password',
    label: readFieldText(fields, 'label'),

    // nixie refuses a text that is no address, and says how to write one
    sites: [URL.parse(site)?.origin ?? site],
    username: username === '' ? null : username,
    password: readFieldText(fields, 'password'),
    isAssistantOwned:
      fields?.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked === true,
    ...(groupID === '' ? {} : { groupID }),
  };
}
