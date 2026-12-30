import type { InputOf } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { parseURL } from '../../system/utils/parse-url.ts';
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
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
      ref={form}
    >
      <label>
        Label <input autoComplete="off" name="label" required />
      </label>
      <label>
        Site, such as https://forum.example.org{' '}
        <input autoComplete="off" inputMode="url" name="site" required />
      </label>
      <label>
        Username <input autoComplete="off" name="username" />
      </label>
      <label>
        Password <input autoComplete="new-password" name="password" required type="password" />
      </label>
      <GroupField groups={props.groups} label="Group" />
      <label className={pageStyles.check}>
        <input name="assistant-made" type="checkbox" /> The assistant made this account
      </label>
      <button className={pageStyles.button} disabled={add.isPending} type="submit">
        Add entry
      </button>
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
    sites: [parseURL(site)?.origin ?? site],
    username: username === '' ? null : username,
    password: readFormText(form, 'password'),
    isAssistantOwned: made instanceof HTMLInputElement && made.checked,
    ...(groupID === '' ? {} : { groupID }),
  };
}
