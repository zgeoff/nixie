import type { ReactNode } from 'react';
import { Children, useState } from 'react';
import { css } from '../../styled-system/css';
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

const cover = css({
  alignItems: 'center',
  backgroundColor: 'canvas/80',
  display: 'flex',
  inset: '0',
  justifyContent: 'center',
  padding: '4',
  position: 'fixed',
  zIndex: '20',
});

const box = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'lg',
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  maxWidth: 'md',
  padding: '4',
  width: 'full',
});

const field = css({
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  gap: '1',
  '& input': {
    backgroundColor: 'surface',
    borderColor: 'borderStrong',
    borderWidth: '1px',
    padding: '2',
  },
});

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
    return (
      <div className={cover}>
        <div aria-label="Passkey added" aria-modal="true" className={box} role="dialog">
          <h2 className={pageStyles.subheading}>Passkey added</h2>
          {Children.toArray(notes)}
          <div className={pageStyles.actions}>
            <button
              className={pageStyles.button}
              onClick={() => {
                props.onEnd('added');
              }}
              type="button"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (props.asked === 'offer' && !hasOffer(adding)) {
    return null;
  }

  return (
    <div className={cover}>
      <form
        aria-label="Add a passkey"
        aria-modal="true"
        className={box}
        onSubmit={(event) => {
          event.preventDefault();
          void adding.run({ code: code.trim(), label: label.trim() });
        }}
        role="dialog"
      >
        <h2 className={pageStyles.subheading}>Add a passkey</h2>
        <p>
          nixie asks for your passkey to open a browser you locked, and before you give it more
          freedom, so nobody else can do that from a browser you left open.
        </p>
        {adding.step === 'needs-code' ? (
          <label className={field}>
            Code from nixie enrol-code, which you run on the host
            <input
              autoComplete="one-time-code"
              onChange={(event) => {
                setCode(event.target.value);
              }}
              required
              value={code}
            />
          </label>
        ) : null}
        {adding.endsOthers ? (
          <p>Adding one here removes every passkey that nixie holds now.</p>
        ) : null}
        <label className={field}>
          Name (optional)
          <input
            maxLength={64}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            value={label}
          />
        </label>
        {adding.mayHaveOthers ? (
          <label className={pageStyles.check}>
            <input
              checked={adding.endsOthers}
              disabled={adding.isChoiceFixed}
              onChange={(event) => {
                adding.updateEndsOthers(event.target.checked);
              }}
              type="checkbox"
            />
            Remove my other passkeys
          </label>
        ) : null}
        {adding.message === null ? null : <p role="alert">{adding.message}</p>}
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            disabled={adding.isPending || adding.step === 'starting' || adding.step === 'blocked'}
            type="submit"
          >
            {adding.endsOthers ? 'Remove them and add this one' : 'Add a passkey'}
          </button>
          <button
            className={pageStyles.button}
            disabled={adding.isStoring}
            onClick={() => {
              props.onEnd('left');
            }}
            type="button"
          >
            Not now
          </button>
        </div>
      </form>
    </div>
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
