import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Fragment, createElement, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { readPasskeyNotes } from '../../system/passkeys/read-passkey-notes.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writePasskeyAdd } from './write-passkey-add.ts';
import type { PasskeyAddInput } from './write-passkey-add.ts';

export interface PasskeyAddFormProps {
  // Whether a passkey you have can allow the new one in place of a code.
  readonly hasLivePasskey: boolean;
}

interface Shown {
  // What went wrong, or null.
  readonly sentence: string | null;
  readonly isAdded: boolean;

  // What the modules say to do next with the new passkey.
  readonly notes: readonly ReactNode[];
}

const fields = css({ display: 'flex', flexDirection: 'column', gap: '2', maxWidth: 'md' });

// Adds a passkey, with a code from the host or with a tap of one you have.
export function PasskeyAddForm(props: PasskeyAddFormProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [openSheet, setOpenSheet] = useState<(() => void) | null>(null);

  const waitForPress = () =>
    new Promise<void>((resolve) => {
      // a function in state is called, so wrap it
      setOpenSheet(() => () => {
        setOpenSheet(null);
        resolve();
      });
    });

  const add = useMutation({
    mutationFn: async (input: PasskeyAddInput): Promise<Shown> => {
      const end = await writePasskeyAdd(nixie, input, waitForPress);

      if (end.kind === 'not-added') {
        return { sentence: end.sentence, isAdded: false, notes: [] };
      }

      // the dialog asks before it removes the others, and shows the notes itself
      if (end.kind === 'needs-replace') {
        const answer = await nixie.passkeys.request({ code: input.code, label: input.label });

        return { sentence: null, isAdded: answer === 'added', notes: [] };
      }

      const notes = await readPasskeyNotes(modules, nixie);

      return { sentence: null, isAdded: true, notes };
    },
    onSuccess: (shown) => {
      if (shown.isAdded) {
        setCode('');
        setLabel('');
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
  });

  const typedCode = code.trim();
  const typedLabel = label.trim();
  const sentence = add.isError ? describeRequestError(add.error) : (add.data?.sentence ?? null);

  return (
    <>
      <form
        aria-label="Add a passkey"
        className={fields}
        onSubmit={(event) => {
          event.preventDefault();

          add.mutate({
            code: typedCode === '' ? null : typedCode,
            label: typedLabel === '' ? null : typedLabel,
          });
        }}
      >
        <TextField
          label="Name (optional)"
          name="passkey-name"
          placeholder="My laptop"
          maxLength={64}
          onChange={(event) => {
            setLabel(event.target.value);
          }}
          value={label}
        />
        <TextField
          label="Code from nixie enrol-code"
          name="enrolment-code"
          placeholder="Paste the enrolment code"
          hint={
            props.hasLivePasskey ? 'Leave blank to approve with an existing passkey.' : undefined
          }
          autoComplete="off"
          onChange={(event) => {
            setCode(event.target.value);
          }}
          value={code}
          spellCheck={false}
          autoCapitalize="none"
        />
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={add.isPending || (typedCode === '' && !props.hasLivePasskey)}
          label={typedCode === '' ? 'Add with a passkey' : 'Add with the code'}
        />
      </form>
      {openSheet === null ? null : (
        <button className={pageStyles.button} onClick={openSheet} type="button">
          Use your passkey
        </button>
      )}
      {sentence === null ? null : <p role="alert">{sentence}</p>}
      {add.data?.isAdded === true ? <p role="status">The passkey was added.</p> : null}
      {createElement(Fragment, null, ...(add.data?.notes ?? []))}
    </>
  );
}
