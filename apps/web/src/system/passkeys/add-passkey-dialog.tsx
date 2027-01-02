import {
  Dialog,
  ErrorNote,
  FormDialog,
  Inline,
  Loading,
  Notice,
  Pressable,
  TextField,
  TickRow,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { Fragment, createElement, useState } from 'react';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { PasskeyAnswer, TypedPasskey } from './create-passkey-desk.ts';
import { readPasskeyNotes } from './read-passkey-notes.ts';
import { useAddPasskey } from './use-add-passkey.ts';
import type { AddPasskey } from './use-add-passkey.ts';
import { useAddWithPasskey } from './use-add-with-passkey.ts';

export interface AddPasskeyDialogProps {
  // offer: you just signed in, and it shows only when this browser can add one with no code. press:
  // something you pressed waits for it.
  readonly asked: 'offer' | 'press';

  // what you typed before it opened, and what the page that asked can add to it
  readonly typed?: TypedPasskey;
  readonly onEnd: (answer: PasskeyAnswer) => void;
}

// Adds a passkey to this browser, with the host's code that signed it in, with one you type, or with a
// passkey you have. What to do with it next follows in the same dialog.
export function AddPasskeyDialog(props: AddPasskeyDialogProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const typed = props.typed;
  const addWithPasskey = typed?.addWithPasskey;

  // what to do next, once the new passkey is stored
  const [next, setNext] = useState<ReactNode>(null);
  const typedCode = typed?.code ?? null;
  const [needsReplace, setNeedsReplace] = useState(false);
  const canAllow = addWithPasskey !== undefined && typedCode === null && !needsReplace;
  const approval = useAddWithPasskey();
  const [code, setCode] = useState(typedCode ?? '');
  const [label, setLabel] = useState(typed?.label ?? '');

  const finish = (): void => {
    props.onEnd('added');
  };

  const showNext = async (): Promise<void> => {
    if (typed?.renderNextStep !== undefined) {
      setNext(typed.renderNextStep(finish));

      return;
    }

    const notes = await readPasskeyNotes(modules, nixie);

    if (notes.length === 0) {
      finish();
    } else {
      setNext(createElement(Fragment, null, ...notes));
    }
  };

  const adding = useAddPasskey(nixie, typedCode, canAllow, showNext);

  if (next !== null) {
    return (
      <Dialog
        footer={
          <Pressable
            data-dialog-focus=""
            kind="plain"
            label="Later"
            onClick={finish}
            size="medium"
          />
        }
        heading="Passkey added"
        key="added"
        onDismiss={finish}
        size="form"
      >
        {next}
      </Dialog>
    );
  }

  if (props.asked === 'offer' && !hasOffer(adding)) {
    return null;
  }

  // An empty code has a passkey you have allow the new one.
  const isCodeOptional = canAllow && adding.step === 'needs-code';
  const usesPasskey = isCodeOptional && code.trim() === '';
  const message = approval.message ?? adding.message;
  const addLabel = usesPasskey ? 'Add with a passkey' : 'Add a passkey';
  const answer = approval.answer;

  const submit = async (): Promise<void> => {
    if (addWithPasskey === undefined || !usesPasskey) {
      await adding.run({ code: code.trim(), label: label.trim() });

      return;
    }

    const end = await approval.run(addWithPasskey, label.trim());

    if (end === 'added') {
      await showNext();
    } else if (end === 'needs-replace') {
      setNeedsReplace(true);
    }
  };

  return (
    <FormDialog
      canSubmit={
        !approval.isPending &&
        !adding.isPending &&
        adding.step !== 'starting' &&
        adding.step !== 'blocked'
      }
      cancelLabel={answer === null ? 'Not now' : 'Cancel'}
      hasChanges={typedCode !== null || label !== ''}
      heading="Add a passkey"
      isPending={adding.isStoring || (approval.isPending && answer === null)}
      onClose={() => {
        if (answer === null) {
          props.onEnd('left');
        } else {
          answer('cancel');
        }
      }}
      onSubmit={() => {
        void submit();
      }}
      startsAtCancel
      status={
        <>
          {message === null ? null : <ErrorNote>{message}</ErrorNote>}
          {approval.isPending && answer === null ? <Loading>Adding your passkey…</Loading> : null}
          {answer === null ? null : (
            <Inline>
              <Pressable
                autoFocus
                kind="sky"
                label="Use your passkey"
                onClick={() => {
                  answer('continue');
                }}
                size="small"
              />
            </Inline>
          )}
        </>
      }
      submitLabel={adding.endsOthers ? 'Remove them and add this one' : addLabel}
      tone={adding.endsOthers ? 'destructive' : 'main'}
    >
      <p>You’ll need your passkey to unlock this browser or give nixie more freedom.</p>
      {adding.step === 'needs-code' ? (
        <TextField
          autoComplete="one-time-code"
          label="Code from nixie enrol-code"
          hint={
            isCodeOptional
              ? 'Leave blank to approve with a passkey you have.'
              : 'Run the command on the host.'
          }
          placeholder="Paste the enrolment code"
          onChange={(event) => {
            setCode(event.target.value);
          }}
          required={!isCodeOptional}
          value={code}
        />
      ) : null}
      <TextField
        label="Name (optional)"
        maxLength={64}
        placeholder="My laptop"
        onChange={(event) => {
          setLabel(event.target.value);
        }}
        value={label}
      />
      {adding.mayHaveOthers ? (
        <TickRow
          isDisabled={adding.isChoiceFixed}
          isTicked={adding.endsOthers}
          label="Remove my other passkeys"
          onTick={adding.updateEndsOthers}
        />
      ) : null}
      {adding.endsOthers ? (
        <div role="status">
          <Notice tone="pink">Adding one here removes every passkey that nixie holds now.</Notice>
        </div>
      ) : null}
    </FormDialog>
  );
}

// Once the offer shows it stays, so a failed try can say why.
function hasOffer(adding: AddPasskey): boolean {
  return (
    adding.hasPressed ||
    adding.step === 'ready' ||
    (adding.message !== null && adding.step !== 'blocked')
  );
}
