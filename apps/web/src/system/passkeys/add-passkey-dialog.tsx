import type { ReactNode } from 'react';
import { Fragment, createElement, useState } from 'react';
import { css } from '../../styled-system/css';
import { ConfirmationDialog } from '../design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { TextField } from '../design/text-field/text-field.tsx';
import { TickBox } from '../design/tick-box/tick-box.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { PasskeyAnswer, TypedPasskey } from './create-passkey-desk.ts';
import { readPasskeyNotes } from './read-passkey-notes.ts';
import { useAddPasskey } from './use-add-passkey.ts';
import type { AddPasskey } from './use-add-passkey.ts';

export interface AddPasskeyDialogProps {
  // offer: you just signed in, and it shows only when this browser can add one with no code. press:
  // something you pressed waits for it.
  readonly asked: 'offer' | 'press';

  // what you typed before it opened
  readonly typed?: TypedPasskey;
  readonly onEnd: (answer: PasskeyAnswer) => void;
}

const warning = css({
  backgroundColor: 'bg.needsYou',
  borderRadius: 'panelField',
  padding: '3',
  textStyle: 'noteStrong',
});

const removeLabel = 'Remove my other passkeys';

// Adds a passkey to this browser, with the host's code that signed it in or with one you type.
export function AddPasskeyDialog(props: AddPasskeyDialogProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();

  // what the modules say to do next, once the new passkey is stored
  const [notes, setNotes] = useState<readonly ReactNode[]>([]);
  const typedCode = props.typed?.code ?? null;

  const adding = useAddPasskey(nixie, typedCode, async () => {
    const read = await readPasskeyNotes(modules, nixie);

    if (read.length === 0) {
      props.onEnd('added');
    } else {
      setNotes(read);
    }
  });

  const [code, setCode] = useState(typedCode ?? '');
  const [label, setLabel] = useState(props.typed?.label ?? '');

  if (notes.length > 0) {
    const finish = (): void => {
      props.onEnd('added');
    };

    return (
      <ConfirmationDialog key="added" heading="Passkey added" onDismiss={finish}>
        {createElement(Fragment, null, ...notes)}
        <div className={pageStyles.actions}>
          <Pressable
            data-dialog-focus=""
            kind="plain"
            label="Later"
            onClick={finish}
            size="medium"
          />
        </div>
      </ConfirmationDialog>
    );
  }

  if (props.asked === 'offer' && !hasOffer(adding)) {
    return null;
  }

  const leave = (): void => {
    props.onEnd('left');
  };

  return (
    <ConfirmationDialog heading="Add a passkey" onDismiss={adding.isStoring ? null : leave}>
      <form
        className={pageStyles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void adding.run({ code: code.trim(), label: label.trim() });
        }}
      >
        <p>You’ll need your passkey to unlock this browser or give nixie more freedom.</p>
        {adding.step === 'needs-code' ? (
          <TextField
            autoComplete="one-time-code"
            label="Code from nixie enrol-code"
            hint="Run the command on the host."
            placeholder="Paste the enrolment code"
            onChange={(event) => {
              setCode(event.target.value);
            }}
            required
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
          <label className={pageStyles.check}>
            <TickBox
              disabled={adding.isChoiceFixed}
              isTicked={adding.endsOthers}
              label={removeLabel}
              onTick={adding.updateEndsOthers}
            />
            {removeLabel}
          </label>
        ) : null}
        {adding.endsOthers ? (
          <p className={warning} role="status">
            Adding one here removes every passkey that nixie holds now.
          </p>
        ) : null}
        {adding.message === null ? null : (
          <p className={warning} role="alert">
            {adding.message}
          </p>
        )}
        <div className={pageStyles.actions}>
          <Pressable
            disabled={adding.isPending || adding.step === 'starting' || adding.step === 'blocked'}
            kind={adding.endsOthers ? 'pink' : 'sky'}
            label={adding.endsOthers ? 'Remove them and add this one' : 'Add a passkey'}
            size={adding.endsOthers ? 'small' : 'medium'}
            type="submit"
          />
          <Pressable
            data-dialog-focus=""
            disabled={adding.isStoring}
            kind="plain"
            label="Not now"
            onClick={leave}
            size="medium"
          />
        </div>
      </form>
    </ConfirmationDialog>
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
