import { FormDialog, TextField } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useEffect, useEffectEvent, useState } from 'react';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CredentialFields } from './credential-fields.tsx';
import { isDayOver } from './is-day-over.ts';
import { pickQuestionID } from './pick-question-id.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { NewAccount, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface SignInDialogProps {
  readonly provider: ShownProvider;
  readonly onClose: () => void;
  readonly onConnected: (account: NewAccount) => void;

  // told the name typed and the approval that connecting it waits for
  readonly onAsked: (label: string, questionID: string) => void;
}

// Adds an account and never changes another one. What you paste goes with the dialog.
export function SignInDialog(props: SignInDialogProps): ReactNode {
  const nixie = useNixieClient();
  const provider = props.provider;
  const isPasted = provider.connect === 'paste';
  const refresh = useAccountRefresh();
  const [label, setLabel] = useState('');
  const [lastDay, setLastDay] = useState('');
  const isOver = isPasted && isDayOver(lastDay, nixie.now());

  const connect = useSecretSave('models.connect', provider, {
    onSaved: (saved, result) => {
      if (result.kind === 'ran' && result.value !== null) {
        props.onConnected({ label: saved.label, ...result.value });
      }
    },
    refresh,
  });

  const questionID = pickQuestionID(connect.error);

  const noteAsked = useEffectEvent((id: string) => {
    props.onAsked(label.trim(), id);
  });

  useEffect(() => {
    if (questionID !== null) {
      noteAsked(questionID);
    }
  }, [questionID]);

  const submitLabel = isPasted ? 'Connect' : 'Get a code';

  return (
    <FormDialog
      canSubmit={
        !connect.isPending &&
        !isOver &&
        label.trim() !== '' &&
        (!isPasted || connect.secret.trim() !== '')
      }
      heading={`Connect ${provider.name}`}
      isPending={connect.isPending && connect.press.openSheet === null}
      onClose={props.onClose}
      onSubmit={() => {
        connect.mutate({
          provider: provider.id,
          label: label.trim(),
          ...(isPasted ? { key: connect.secret.trim() } : {}),
          ...(isPasted && lastDay !== '' ? { lastDay } : {}),
        });
      }}
      status={
        <PressFeedback error={connect.error} press={connect.press} waiting="Connecting it">
          The account was not connected.
        </PressFeedback>
      }
      submitLabel={connect.isPending ? 'Connecting…' : submitLabel}
    >
      <TextField
        data-dialog-focus=""
        disabled={connect.isPending}
        hint="What you call it, such as Studio."
        label="Account name"
        maxLength={120}
        onChange={(event) => {
          setLabel(event.target.value);
        }}
        required
        value={label}
      />
      {isPasted ? (
        <CredentialFields
          isDisabled={connect.isPending}
          isOver={isOver}
          lastDay={lastDay}
          onLastDay={setLastDay}
          onSecret={connect.setSecret}
          provider={provider}
          secret={connect.secret}
        />
      ) : null}
    </FormDialog>
  );
}
