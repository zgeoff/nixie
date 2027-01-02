import { FormDialog, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CredentialFields } from './credential-fields.tsx';
import { isDayOver } from './is-day-over.ts';
import { nameCredential } from './name-credential.ts';
import { namePurpose } from './name-purpose.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { ShownConnection, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

interface ReplaceDialogProps {
  readonly provider: ShownProvider;
  readonly account: ShownConnection;
  readonly onClose: () => void;
}

// Gives an account a new credential or a new sign-in. The tick holds for the account as the dialog
// shows it, so a change from elsewhere takes it off.
export function ReplaceDialog(props: ReplaceDialogProps): ReactNode {
  const nixie = useNixieClient();
  const provider = props.provider;
  const account = props.account;
  const isPasted = provider.connect === 'paste';
  const credential = nameCredential(provider);
  const refresh = useAccountRefresh();
  const [lastDay, setLastDay] = useState('');
  const isOver = isPasted && isDayOver(lastDay, nixie.now());
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const basis = JSON.stringify([account.revision, account.permissions, account.choices]);
  const isConfirmed = confirmed === basis;
  const uses = account.permissions.map((purpose) => namePurpose(purpose)).join(', ') || 'None';
  const replace = useSecretSave('models.replace', account, { onSaved: props.onClose, refresh });
  const submitLabel = isPasted ? 'Replace' : 'Get a code';

  return (
    <FormDialog
      canSubmit={
        !replace.isPending && !isOver && isConfirmed && (!isPasted || replace.secret.trim() !== '')
      }
      heading={
        isPasted
          ? `Replace the ${credential} of ${account.label}`
          : `Sign in to ${account.label} again`
      }
      isPending={replace.isPending && replace.press.openSheet === null}
      onClose={props.onClose}
      onSubmit={() => {
        replace.mutate({
          connectionID: account.connectionID,
          expectedRevision: account.revision,
          sameAccount: true,
          ...(isPasted ? { key: replace.secret.trim() } : {}),
          ...(isPasted && lastDay !== '' ? { lastDay } : {}),
        });
      }}
      status={
        <PressFeedback error={replace.error} press={replace.press} waiting="The change">
          {isPasted ? `The ${credential} was not saved.` : 'The sign-in did not start.'}
        </PressFeedback>
      }
      submitLabel={replace.isPending ? 'Connecting…' : submitLabel}
    >
      <p>
        All uses of {account.label} move to the new {credential}, and so do approved requests that
        have not run yet. Open approvals for it close.
      </p>
      <p>Uses: {uses}</p>
      <TickRow
        detail="To change to another account, connect a new one."
        isDisabled={replace.isPending}
        isTicked={isConfirmed}
        label="This is the same account"
        onTick={(isTicked) => {
          const next = isTicked ? basis : null;

          setConfirmed(next);
        }}
      />
      {isPasted ? (
        <CredentialFields
          isDisabled={replace.isPending}
          isOver={isOver}
          lastDay={lastDay}
          onLastDay={setLastDay}
          onSecret={replace.setSecret}
          provider={provider}
          secret={replace.secret}
        />
      ) : null}
    </FormDialog>
  );
}
