import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentForm } from './agent-form.tsx';
import { buildEditInput } from './build-edit-input.ts';
import { NEW_AGENT } from './constants.ts';
import type { AgentSettings, AgentValues, ListedAgent } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';

interface EditAgentProps {
  readonly agent: ListedAgent;
  readonly availableTools: readonly string[];
  readonly name: string;
  readonly settings: AgentSettings;
  readonly onClose: () => void;
}

export function EditAgent(props: EditAgentProps): ReactNode {
  const agent = props.agent;
  const name = props.name;
  const settings = props.settings;
  const saving = useAgentChange('agents.edit', agent, props.onClose);
  const buildInput = (values: AgentValues) => buildEditInput(agent.agentID, name, settings, values);

  return (
    <AgentForm
      agentID={agent.agentID}
      availableTools={props.availableTools}
      base={{
        ...NEW_AGENT,
        name,
        model: settings.model ?? '',
        memory: settings.memory,
        tools: settings.usesDefaultTools === true ? undefined : settings.tools.join('\n'),
        accounts: settings.accounts?.join('\n'),
        skills: settings.skills?.join('\n'),
        places: settings.places?.join('\n'),
      }}
      failure="Couldn’t save the settings."
      fields="edit"
      isSendable={(values) => buildInput(values) !== null}
      label={`Edit ${name}`}
      onCancel={props.onClose}
      onSubmit={(values) => {
        const input = buildInput(values);

        if (input !== null) {
          saving.mutate(input);
        }
      }}
      saving={saving}
      submitLabel="Save"
    >
      <p className={pageStyles.muted}>
        Open Instructions to edit the agent’s persona and instructions.
      </p>
    </AgentForm>
  );
}
