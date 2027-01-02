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
import { Fragment, createElement, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { PasskeyAnswer, TypedPasskey } from './create-passkey-desk.ts';
import { PasskeyStepContext } from './passkey-step-context.ts';
import { readPasskeyNotes } from './read-passkey-notes.ts';
import type { AddWithPasskey, PressChoice } from './types.ts';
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
  const [isNextDone, setNextDone] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const typedCode = typed?.code ?? null;
  const [needsReplace, setNeedsReplace] = useState(false);
  const canAllow = addWithPasskey !== undefined && typedCode === null && !needsReplace;
  const approval = useAddWithPasskey();
  const [code, setCode] = useState(typedCode ?? '');
  const [label, setLabel] = useState(typed?.label ?? '');

  const finish = (): void => {
    props.onEnd('added');
  };

  const readNext = async (passkeyID: string): Promise<ReactNode> => {
    if (typed?.readNextStep !== undefined) {
      return typed.readNextStep(passkeyID, finish);
    }

    const notes = await readPasskeyNotes(modules, nixie, passkeyID);

    return notes.length === 0 ? null : createElement(Fragment, null, ...notes);
  };

  const showNext = async (passkeyID: string): Promise<void> => {
    const step = await readNext(passkeyID);

    if (step === null) {
      finish();
    } else {
      setNext(step);
    }
  };

  const adding = useAddPasskey(nixie, typedCode, canAllow, showNext);
  const name = useRef<HTMLInputElement>(null);
  const hasAnswered = useRef(false);

  // The button that answered an extra press is gone or off by then, and the focus with it.
  useEffect(() => {
    if (!approval.isPending && hasAnswered.current) {
      hasAnswered.current = false;
      name.current?.form?.querySelector<HTMLButtonElement>('button[type=submit]')?.focus();
    }
  }, [approval.isPending]);

  // the button that did the next step is gone by then
  useLayoutEffect(() => {
    if (isNextDone) {
      closeButton.current?.focus();
    }
  }, [isNextDone]);

  if (next !== null) {
    return (
      <Dialog
        footer={
          <Pressable
            data-dialog-focus=""
            kind="plain"
            label={isNextDone ? 'Done' : 'Later'}
            onClick={finish}
            ref={closeButton}
            size="medium"
          />
        }
        heading="Passkey added"
        key="added"
        onDismiss={finish}
        size="form"
      >
        <PasskeyStepContext
          value={() => {
            setNextDone(true);
          }}
        >
          {next}
        </PasskeyStepContext>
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

  const answerPress = (choice: PressChoice): void => {
    hasAnswered.current = true;
    answer?.(choice);
  };

  const submit = async (): Promise<void> => {
    if (addWithPasskey === undefined || !usesPasskey) {
      await adding.run({ code: code.trim(), label: label.trim() });

      return;
    }

    const addAndShowNext: AddWithPasskey = async (given, waitForPress) => {
      const added = await addWithPasskey(given, waitForPress);

      if (added.kind === 'added') {
        await showNext(added.passkeyID);
      }

      return added;
    };

    const end = await approval.run(addAndShowNext, label.trim());

    if (end === 'needs-replace') {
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
          answerPress('cancel');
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
                  answerPress('continue');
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
        ref={name}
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
