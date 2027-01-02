import { FieldGrid, Notice, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { nameCredential } from './name-credential.ts';
import { toSentenceCase } from './to-sentence-case.ts';
import type { ShownProvider } from './types.ts';

interface CredentialFieldsProps {
  readonly provider: ShownProvider;
  readonly isDisabled: boolean;
  readonly secret: string;
  readonly lastDay: string;
  readonly onSecret: (secret: string) => void;
  readonly onLastDay: (lastDay: string) => void;
}

// What to paste for an account, and the day it ends.
export function CredentialFields(props: CredentialFieldsProps): ReactNode {
  const provider = props.provider;
  const credential = nameCredential(provider);

  return (
    <>
      <FieldGrid>
        <TextField
          autoComplete="off"
          disabled={props.isDisabled}
          hint={provider.asks}
          label={toSentenceCase(credential)}
          onChange={(event) => {
            props.onSecret(event.target.value);
          }}
          type="password"
          value={props.secret}
        />
        <TextField
          disabled={props.isDisabled}
          hint="Leave blank for no end date."
          label="Expires"
          onChange={(event) => {
            props.onLastDay(event.target.value);
          }}
          type="date"
          value={props.lastDay}
        />
      </FieldGrid>
      {provider.isPlainHTTP ? (
        <div role="note">
          <Notice tone="yellow">Anyone on your network can read this {credential}.</Notice>
        </div>
      ) : null}
    </>
  );
}
