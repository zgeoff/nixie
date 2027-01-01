import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ClientForm } from './client-form.tsx';
import { NixieAddresses } from './nixie-addresses.tsx';
import { RemoveClientControl } from './remove-client-control.tsx';
import { SetupSteps } from './setup-steps.tsx';
import type { GoogleSetup } from './types.ts';

export interface ClientSectionProps {
  readonly setup: GoogleSetup;
  readonly clientID: string | null;
  readonly isEditing: boolean;
  readonly onEdit: (setup: GoogleSetup | null) => void;
  readonly isClientInUse: boolean;
}

export function ClientSection(props: ClientSectionProps): ReactNode {
  const [action, setAction] = useState<'remove' | 'saved' | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const change = useRef<HTMLButtonElement>(null);

  return (
    <section className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Your Google client</h2>
        <Pressable
          label={showSteps ? 'Hide setup steps' : 'Show setup steps'}
          size="small"
          kind="plain"
          aria-expanded={showSteps}
          onClick={() => {
            setShowSteps(!showSteps);
          }}
        />
      </div>
      {props.clientID === null ? (
        <p>The saved client was removed.</p>
      ) : (
        <p>nixie signs you in with the client {props.clientID}.</p>
      )}
      {showSteps ? <SetupSteps setup={props.setup} /> : <NixieAddresses setup={props.setup} />}
      {props.isClientInUse ? (
        <p className={pageStyles.muted}>
          You can update the secret. To change the client ID or remove the client, first forget
          every account, including those you turned off.
        </p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          ref={change}
          label="Change client"
          kind="plain"
          size="medium"
          aria-expanded={props.isEditing}
          disabled={action === 'remove'}
          onClick={() => {
            setAction(null);

            props.onEdit(props.setup);
          }}
        />
        <RemoveClientControl
          setup={props.setup}
          disabled={props.isClientInUse || props.isEditing}
          isOpen={action === 'remove'}
          onOpenChange={(open) => {
            const next = open ? 'remove' : null;

            setAction(next);
          }}
        />
      </div>
      {props.isEditing ? (
        <ClientForm
          setup={props.setup}
          hasConflict={props.clientID !== props.setup.clientID}
          isClientInUse={props.isClientInUse}
          onClose={() => {
            props.onEdit(null);
            change.current?.focus();
          }}
          onSaved={() => {
            setAction('saved');

            props.onEdit(null);
            change.current?.focus();
          }}
        />
      ) : null}
      {action === 'saved' ? <p role="status">Client saved.</p> : null}
    </section>
  );
}
