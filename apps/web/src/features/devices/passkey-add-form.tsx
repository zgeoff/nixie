import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Fragment, createElement, useLayoutEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { readPasskeyNotes } from '../../system/passkeys/read-passkey-notes.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writePasskeyAdd } from './write-passkey-add.ts';
import type { PasskeyAddInput, PressChoice } from './write-passkey-add.ts';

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

const fields = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '4',
  alignItems: 'start',
});

// Adds a passkey, with a code from the host or with a tap of one you have.
export function PasskeyAddForm(props: PasskeyAddFormProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [label, setLabel] = useState('');
  const [answer, setAnswer] = useState<((choice: PressChoice) => void) | null>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);

  const waitForPress = () =>
    new Promise<PressChoice>((resolve) => {
      setAnswer(() => (choice: PressChoice) => {
        restoreFocus.current = choice === 'cancel';

        setAnswer(null);
        resolve(choice);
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
        const result = await nixie.passkeys.request({ code: input.code, label: input.label });

        return { sentence: null, isAdded: result === 'added', notes: [] };
      }

      const notes = await readPasskeyNotes(modules, nixie);

      return { sentence: null, isAdded: true, notes };
    },
    onSuccess: (shown) => {
      if (shown.isAdded) {
        setOpen(false);
        setCode('');
        setLabel('');
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
  });

  const typedCode = code.trim();
  const typedLabel = label.trim();
  const needsCode = !props.hasLivePasskey && typedCode === '';
  const sentence = add.isError ? describeRequestError(add.error) : (add.data?.sentence ?? null);

  useLayoutEffect(() => {
    if (restoreFocus.current && !add.isPending) {
      restoreFocus.current = false;

      const target = needsCode ? codeInput : submit;

      target.current?.focus();
    }
  }, [add.isPending, needsCode]);

  const dismiss = () => {
    setOpen(false);
    setCode('');
    setLabel('');

    add.reset();
  };

  return (
    <>
      <div>
        <Pressable
          kind="sky"
          size="medium"
          icon="add"
          label="Add a passkey"
          aria-haspopup="dialog"
          onClick={() => {
            add.reset();

            setOpen(true);
          }}
        />
      </div>
      {isOpen ? (
        <ConfirmationDialog heading="Add a passkey" onDismiss={add.isPending ? null : dismiss}>
          <form
            aria-label="Add a passkey"
            className={fields}
            onSubmit={(event) => {
              event.preventDefault();

              if (add.isPending || needsCode) {
                return;
              }

              add.mutate({
                code: typedCode === '' ? null : typedCode,
                label: typedLabel === '' ? null : typedLabel,
              });
            }}
          >
            <TextField
              data-dialog-focus=""
              label="Name (optional)"
              name="passkey-name"
              disabled={add.isPending}
              hint="Leave blank to use this browser’s name."
              placeholder="My laptop"
              maxLength={64}
              onChange={(event) => {
                add.reset();

                setLabel(event.target.value);
              }}
              value={label}
            />
            <TextField
              label="Code from nixie enrol-code"
              name="enrolment-code"
              ref={codeInput}
              type="password"
              disabled={add.isPending}
              required={!props.hasLivePasskey}
              placeholder="Paste the enrolment code"
              hint={
                props.hasLivePasskey
                  ? 'Leave blank to approve with an existing passkey.'
                  : 'Run nixie enrol-code on the host for a one-time code.'
              }
              autoComplete="off"
              onChange={(event) => {
                add.reset();

                setCode(event.target.value);
              }}
              value={code}
              spellCheck={false}
              autoCapitalize="none"
            />
            <div className={pageStyles.actions}>
              <Pressable
                kind="sky"
                size="medium"
                type="submit"
                ref={submit}
                disabled={add.isPending || needsCode}
                label={
                  props.hasLivePasskey && typedCode === ''
                    ? 'Add with a passkey'
                    : 'Add with the code'
                }
              />
              {answer === null ? (
                <Pressable
                  type="button"
                  kind="plain"
                  size="medium"
                  label="Cancel"
                  onClick={dismiss}
                  disabled={add.isPending}
                />
              ) : null}
            </div>
          </form>
          {add.isPending && answer === null ? <p role="status">Adding your passkey…</p> : null}
          {answer === null ? null : (
            <div
              className={pageStyles.actions}
              role="group"
              aria-label="Continue adding a passkey"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();

                  answer('cancel');
                }
              }}
            >
              <Pressable
                kind="sky"
                autoFocus
                size="medium"
                label="Use your passkey"
                onClick={() => {
                  answer('continue');
                }}
              />
              <Pressable
                kind="plain"
                size="medium"
                label="Cancel"
                onClick={() => {
                  answer('cancel');
                }}
              />
            </div>
          )}
          {sentence === null ? null : <p role="alert">{sentence}</p>}
        </ConfirmationDialog>
      ) : null}
      {add.data?.isAdded === true ? <p role="status">The passkey was added.</p> : null}
      {createElement(Fragment, null, ...(add.data?.notes ?? []))}
    </>
  );
}
