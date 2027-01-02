import { Dialog, List, Pressable, Row, TextAction } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { P, match } from 'ts-pattern';
import { ApprovalWait } from './approval-wait.tsx';
import { formatProviderFacts } from './format-provider-facts.ts';
import { SetupDialog } from './setup-dialog.tsx';
import { SetupRun } from './setup-run.tsx';
import { SignInDialog } from './sign-in-dialog.tsx';
import type { AccountSetup, ModelsRead, NewAccount, ShownProvider } from './types.ts';

interface ConnectDialogProps {
  readonly models: ModelsRead;

  // the provider to connect to, or null to choose one first
  readonly provider: ShownProvider | null;
  readonly onClose: () => void;

  // told the account's name once it is connected
  readonly onConnected: (label: string) => void;

  // takes the choices that wait for a sign-in, once the dialog closes
  readonly onLater: (setup: AccountSetup) => void;
}

type Step =
  | { readonly kind: 'provider' }
  | { readonly kind: 'sign-in'; readonly provider: ShownProvider }
  | { readonly kind: 'asked'; readonly label: string; readonly questionID: string }
  | { readonly kind: 'setup'; readonly provider: ShownProvider; readonly account: NewAccount }
  | { readonly kind: 'run'; readonly provider: ShownProvider; readonly setup: AccountSetup };

// Connects an account in three steps: the provider, the sign-in, then what it may do. The last one
// can be skipped.
export function ConnectDialog(props: ConnectDialogProps): ReactNode {
  const models = props.models;
  const onClose = props.onClose;

  const firstStep: Step =
    props.provider === null ? { kind: 'provider' } : { kind: 'sign-in', provider: props.provider };

  const [step, setStep] = useState<Step>(firstStep);

  return match(step)
    .with({ kind: 'provider' }, () => (
      <Dialog
        footer={<Pressable kind="plain" label="Cancel" onClick={onClose} size="medium" />}
        heading="Connect an account"
        onDismiss={onClose}
        size="form"
      >
        <List aria-label="Providers">
          {models.providers
            .filter((provider) => provider.connect !== 'none')
            .map((provider) => (
              <Row
                facts={formatProviderFacts(provider)}
                key={provider.id}
                linkArea="row"
                title={
                  <TextAction
                    onClick={() => {
                      setStep({ kind: 'sign-in', provider });
                    }}
                    size="medium"
                  >
                    {provider.name}
                  </TextAction>
                }
              />
            ))}
        </List>
      </Dialog>
    ))
    .with({ kind: 'sign-in' }, (open) => (
      <SignInDialog
        onAsked={(label, questionID) => {
          setStep({ kind: 'asked', label, questionID });
        }}
        onClose={onClose}
        onConnected={(account) => {
          setStep({ kind: 'setup', provider: open.provider, account });
        }}
        provider={open.provider}
      />
    ))
    .with({ kind: 'asked' }, (asked) => (
      <Dialog
        footer={<Pressable kind="plain" label="Close" onClick={onClose} size="medium" />}
        heading={`Connect ${asked.label}`}
        onDismiss={onClose}
      >
        <ApprovalWait questionID={asked.questionID}>{`Connecting ${asked.label}`}</ApprovalWait>
      </Dialog>
    ))
    .with({ kind: P.union('setup', 'run') }, (open) => {
      const provider = open.provider;
      const isRunning = open.kind === 'run';
      const added = isRunning ? open.setup : open.account;

      const account = models.connections.find(
        (connection) => connection.connectionID === added.connectionID,
      );

      const isWaiting = added.pending && account?.state !== 'connected';

      return isRunning ? (
        <SetupRun
          account={account}
          isInDialog
          onClose={() => {
            onClose();

            if (isWaiting && account?.signIn?.state !== 'failed') {
              props.onLater(open.setup);
            }
          }}
          onDone={() => {
            onClose();

            props.onConnected(added.label);
          }}
          provider={provider}
          setup={open.setup}
        />
      ) : (
        <SetupDialog
          account={account}
          added={open.account}
          isWaiting={isWaiting}
          onClose={() => {
            onClose();

            if (!isWaiting) {
              props.onConnected(added.label);
            }
          }}
          onSave={(draft) => {
            setStep({
              kind: 'run',
              provider,
              setup: { ...draft, ...open.account, provider: provider.id },
            });
          }}
          provider={provider}
        />
      );
    })
    .exhaustive();
}
