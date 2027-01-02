import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentAccess } from './agent-access.tsx';
import { AgentForm } from './agent-form.tsx';
import { NEW_AGENT } from './constants.ts';
import type { AgentSettings, ListedAgent } from './types.ts';
import { useAgentChange } from './use-agent-change.ts';

interface CloneAgentProps {
  readonly agent: ListedAgent;
  readonly name: string;
  readonly settings: AgentSettings;
  readonly onClose: () => void;
}

export function CloneAgent(props: CloneAgentProps): ReactNode {
  const settings = props.settings;
  const saving = useAgentChange('agents.clone', props.agent, props.onClose);

  return (
    <AgentForm
      base={NEW_AGENT}
      failure="Couldn’t clone the agent."
      fields="clone"
      label={`Clone ${props.name}`}
      onCancel={props.onClose}
      onSubmit={(values) => {
        saving.mutate({ agentID: props.agent.agentID, name: values.name.trim() });
      }}
      saving={saving}
      submitLabel="Clone agent"
    >
      <p className={pageStyles.muted}>
        You’ll copy {props.name}’s settings. The new agent can see only the memories, notes and
        moments marked system.
      </p>
      <AgentAccess settings={settings} showPreferences />
    </AgentForm>
  );
}
