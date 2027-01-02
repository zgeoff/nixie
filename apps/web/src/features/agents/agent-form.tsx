import { FormDialog, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { AgentChangeStatus } from './agent-change-status.tsx';
import type { AgentChangeStatusProps } from './agent-change-status.tsx';
import { AgentFields } from './agent-fields.tsx';
import type { AgentValues } from './types.ts';

interface AgentFormProps {
  readonly agentID?: string;
  readonly label: string;
  readonly submitLabel: string;
  readonly base: AgentValues;
  readonly fields: 'create' | 'edit' | 'clone';
  readonly children?: ReactNode;
  readonly isSendable?: (values: AgentValues) => boolean;
  readonly onSubmit: (values: AgentValues) => void;
  readonly onCancel: () => void;
  readonly saving: AgentChangeStatusProps['change'] & {
    readonly isPending: boolean;
    readonly isBusy: boolean;
  };
  readonly failure: string;
}

export function AgentForm(props: AgentFormProps): ReactNode {
  const [typed, setTyped] = useState<Partial<AgentValues>>({});
  const values = { ...props.base, ...typed };
  const saving = props.saving;
  const isSent = saving.isPending || saving.questionID !== null;

  return (
    <FormDialog
      canSubmit={!isSent && values.name.trim() !== '' && (props.isSendable?.(values) ?? true)}
      heading={props.label}
      isPending={saving.isBusy}
      onClose={props.onCancel}
      onSubmit={() => {
        props.onSubmit(values);
      }}
      status={<AgentChangeStatus change={saving}>{props.failure}</AgentChangeStatus>}
      submitLabel={props.submitLabel}
    >
      <fieldset disabled={isSent}>
        <Stack>
          <AgentFields
            agentID={props.agentID}
            fields={props.fields}
            onChange={(change) => {
              setTyped((current) => ({ ...current, ...change }));
            }}
            values={values}
          />
          {props.children}
        </Stack>
      </fieldset>
    </FormDialog>
  );
}
