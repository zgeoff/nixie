import { FormDialog } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { SetupFields } from './setup-fields.tsx';
import { SignInState } from './sign-in-state.tsx';
import type { NewAccount, SetupDraft, ShownConnection, ShownProvider } from './types.ts';

interface SetupDialogProps {
  readonly provider: ShownProvider;
  readonly added: NewAccount;

  // undefined until nixie lists the account
  readonly account: ShownConnection | undefined;

  // whether its sign-in is still to finish
  readonly isWaiting: boolean;
  readonly onSave: (draft: SetupDraft) => void;
  readonly onClose: () => void;
}

const empty: SetupDraft = { allowed: [], choices: {}, profile: '' };

// What a new account may do, and the models to choose from it. Every use starts off.
export function SetupDialog(props: SetupDialogProps): ReactNode {
  const added = props.added;
  const isWaiting = props.isWaiting;
  const [draft, setDraft] = useState(empty);

  const hasChoice =
    draft.allowed.length > 0 || Object.values(draft.choices).some((model) => model !== '');

  return (
    <FormDialog
      canSubmit={hasChoice && !(isWaiting && props.account?.signIn?.state === 'failed')}
      cancelLabel={isWaiting ? 'Close' : 'Skip'}
      heading={`Set up ${added.label}`}
      isPending={false}
      onClose={props.onClose}
      onSubmit={() => {
        props.onSave(draft);
      }}
      submitLabel="Save"
    >
      {added.pending ? (
        <SignInState
          account={props.account}
          added={added}
          isWaiting={isWaiting}
          provider={props.provider}
        />
      ) : null}
      <SetupFields draft={draft} onDraft={setDraft} provider={props.provider} />
    </FormDialog>
  );
}
