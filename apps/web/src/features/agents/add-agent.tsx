import type { ReactNode } from 'react';
import { AgentForm } from './agent-form.tsx';
import { buildCreateInput } from './build-create-input.ts';
import { NEW_AGENT } from './constants.ts';
import type { Agents } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';

interface AddAgentProps {
  readonly agents: Agents;
  readonly availableTools: readonly string[];
  readonly onClose: () => void;
}

export function AddAgent(props: AddAgentProps): ReactNode {
  const saving = useAgentChange('agents.create', props.agents, props.onClose);

  return (
    <AgentForm
      availableTools={props.availableTools}
      base={NEW_AGENT}
      failure="Couldn’t add the agent."
      fields="create"
      label="Add an agent"
      onCancel={props.onClose}
      onSubmit={(values) => {
        saving.mutate(buildCreateInput(values));
      }}
      saving={saving}
      submitLabel="Add agent"
    />
  );
}
