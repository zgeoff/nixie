import { Inline, Pressable, Stack, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';
import type { LockOpener, LockView, NamedPasskey } from './types.ts';
import type { LockChange } from './use-lock-change.ts';
import { writePasskeyCopy } from './write-passkey-copy.ts';

interface PasskeyAccessFormProps {
  readonly passkey: NamedPasskey;
  readonly view: LockView;
  readonly lockChange: LockChange;
}

// Lets one more passkey open your locks, with a passkey that does or with the recovery code.
export function PasskeyAccessForm(props: PasskeyAccessFormProps): ReactNode {
  const nixie = useNixieClient();
  const [isWrongCode, setWrongCode] = useState(false);
  const change = props.lockChange.change;
  const passkey = props.passkey;

  const give = (opener: LockOpener): void => {
    change.mutate(async () => {
      await writePasskeyCopy(
        nixie,
        { view: props.view, passkeyID: passkey.passkeyID, opener },
        props.lockChange.waitForPress,
      );

      return null;
    });
  };

  return (
    <form
      aria-label={`Let ${passkey.name} open locked secrets`}
      onSubmit={(event) => {
        event.preventDefault();

        // read once and emptied at once, so the code sits in no state
        const field = event.currentTarget.elements.namedItem('recovery-code');
        const typed = field instanceof HTMLInputElement ? field.value : '';
        const code = parseRecoveryCode(typed);

        setWrongCode(code === null);

        if (code !== null) {
          event.currentTarget.reset();

          give({ kind: 'recovery-code', code });
        }
      }}
    >
      <Stack gap="tight">
        <p>{passkey.name} opens no locked secret yet.</p>
        <TextField
          autoCapitalize="characters"
          autoComplete="off"
          error={
            isWrongCode
              ? 'That is no recovery code. It has 52 letters and digits, in groups of 4.'
              : undefined
          }
          label="Recovery code"
          name="recovery-code"
          placeholder="Paste your recovery code"
          spellCheck={false}
        />
        <Inline>
          <Pressable
            disabled={change.isPending}
            kind="plain"
            label="Use the recovery code"
            size="medium"
            type="submit"
          />
          {props.view.copies.length === 0 ? null : (
            <Pressable
              disabled={change.isPending}
              kind="plain"
              label="Use a passkey that does"
              onClick={() => {
                setWrongCode(false);
                give({ kind: 'passkey' });
              }}
              size="medium"
            />
          )}
        </Inline>
      </Stack>
    </form>
  );
}
