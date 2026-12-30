import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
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
        Use this agent’s settings to start a new agent. It gets none of this agent’s own memories,
        notes or moments, and starts with only what is system.
      </p>
      <dl>
        <dt>Preferred model</dt>
        <dd>{settings.model ?? 'The usual model'}</dd>
        <dt>Memory</dt>
        <dd>{settings.memory ? 'On' : 'Off'}</dd>
        <dt>Tools</dt>
        <dd>
          {settings.usesDefaultTools === true ? 'Every tool' : settings.tools.join(', ') || 'None'}
        </dd>
        <dt>Connected accounts</dt>
        <dd>{formatSelection(settings.accounts)}</dd>
        <dt>Skills</dt>
        <dd>{formatSelection(settings.skills)}</dd>
        <dt>Places</dt>
        <dd>{formatSelection(settings.places, 'External places need approval or a rule')}</dd>
      </dl>
    </AgentForm>
  );
}

function formatSelection(values: readonly string[] | undefined, empty = 'None'): string {
  return values === undefined ? 'Usual access' : values.join(', ') || empty;
}
