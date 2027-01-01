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

export interface AddEntryFormProps {
  readonly groups: readonly VaultGroup[];
}

// Adds the password of an account.
export function AddEntryForm(props: AddEntryFormProps): ReactNode {
  const entryAdd = useEntryAdd(readPasswordEntry);
  const form = entryAdd.form;
  const press = entryAdd.press;
  const add = entryAdd.add;

  return (
    <form
      onChange={entryAdd.onChange}
      aria-label="Add an entry"
      className={entryForm}
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
      ref={form}
    >
      <TextField
        label="Label"
        placeholder="Garden forum"
        autoComplete="off"
        name="label"
        required
      />
      <TextField
        label="Site, such as https://forum.example.org"
        hint="Use an HTTPS address. nixie drops the path after the site name."
        placeholder="https://forum.example.org"
        autoComplete="off"
        inputMode="url"
        name="site"
        required
        spellCheck={false}
        autoCapitalize="none"
      />
      <TextField
        label="Username"
        placeholder="name@example.org"
        hint="Leave empty if the account has no username."
        autoComplete="off"
        name="username"
      />
      <TextField
        label="Password"
        autoComplete="new-password"
        name="password"
        required
        type="password"
      />
      <GroupField groups={props.groups} label="Group" />
      <label className={pageStyles.check}>
        <input name="assistant-made" type="checkbox" /> The assistant made this account
      </label>
      <div>
        <Pressable
          label="Add entry"
          size="medium"
          kind="sky"
          disabled={add.isPending}
          type="submit"
        />
      </div>
      <PasskeyWait press={press} />
      {add.isError ? (
        <p role="alert">{describePressError('The entry was not added.', add.error)}</p>
      ) : null}
      {add.isSuccess ? <p role="status">The entry is added.</p> : null}
      {add.data?.warning === undefined ? null : <p role="alert">Warning: {add.data.warning}</p>}
    </form>
  );
}

function readPasswordEntry(form: HTMLFormElement | null): InputOf<'vault.add'> {
  const groupID = readFormText(form, 'group');
  const username = readFormText(form, 'username');
  const site = readFormText(form, 'site');
  const made = form?.elements.namedItem('assistant-made');

  return {
    kind: 'password',
    label: readFormText(form, 'label'),

    // nixie refuses a text that is no address, and says how to write one
    sites: [URL.parse(site)?.origin ?? site],
    username: username === '' ? null : username,
    password: readFormText(form, 'password'),
    isAssistantOwned: made instanceof HTMLInputElement && made.checked,
    ...(groupID === '' ? {} : { groupID }),
  };
}
