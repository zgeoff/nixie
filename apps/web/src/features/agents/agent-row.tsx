import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentAction } from './agent-action.tsx';
import { CloneAgent } from './clone-agent.tsx';
import { EditAgent } from './edit-agent.tsx';
import type { AgentSettings, ListedAgent } from './types.ts';

type AgentControl = 'edit' | 'clone' | 'retire' | 'set-default';

const labels: Readonly<Record<AgentControl, string>> = {
  edit: 'Edit',
  clone: 'Clone',
  retire: 'Retire',
  'set-default': 'Make default',
};

interface AgentRowProps {
  readonly agent: ListedAgent;
  readonly defaultAgentID: string | null;
  readonly availableTools: readonly string[];
}

export function AgentRow(props: AgentRowProps): ReactNode {
  const [open, setOpen] = useState<AgentControl | null>(null);
  const agent = props.agent;
  const name = agent.name ?? 'Unnamed agent';
  const isDefault = agent.agentID === props.defaultAgentID;
  const controls = pickControls(agent, isDefault);
  const shown = open !== null && controls.includes(open) ? open : null;

  const close = (): void => {
    setOpen(null);
  };

  return (
    <li aria-label={name} className={pageStyles.row}>
      <div className={pageStyles.actions}>
        <span>{name}</span>
        {isDefault ? <span className={pageStyles.muted}>Default</span> : null}
        {agent.state === 'retired' ? <span className={pageStyles.muted}>Retired</span> : null}
        {agent.state === 'held' ? <span className={pageStyles.muted}>Unavailable</span> : null}
      </div>
      {shown === null ? (
        <div className={pageStyles.actions}>
          {controls.map((control) => (
            <button
              aria-label={`${labels[control]} ${name}`}
              className={pageStyles.button}
              key={control}
              onClick={() => {
                setOpen(control);
              }}
              type="button"
            >
              {labels[control]}
            </button>
          ))}
        </div>
      ) : (
        <AgentControlForm
          agent={agent}
          availableTools={props.availableTools}
          name={name}
          onClose={close}
          shown={shown}
        />
      )}
    </li>
  );
}

function pickControls(agent: ListedAgent, isDefault: boolean): readonly AgentControl[] {
  if (agent.state !== 'active' || pickSettings(agent) === null) {
    return [];
  }

  return isDefault ? ['edit', 'clone'] : ['edit', 'clone', 'set-default', 'retire'];
}

function pickSettings(agent: ListedAgent): AgentSettings | null {
  const memory = agent.memory;
  const model = agent.model;
  const tools = agent.tools;

  return memory === undefined || model === undefined || tools === undefined
    ? null
    : { ...agent, memory, model, tools };
}

interface AgentControlFormProps {
  readonly agent: ListedAgent;
  readonly availableTools: readonly string[];
  readonly name: string;
  readonly onClose: () => void;
  readonly shown: AgentControl;
}

function AgentControlForm(props: AgentControlFormProps): ReactNode {
  const agent = props.agent;
  const name = props.name;
  const onClose = props.onClose;
  const settings = pickSettings(agent);

  if (settings === null) {
    return null;
  }

  return match(props.shown)
    .with('edit', () => (
      <EditAgent
        agent={agent}
        availableTools={props.availableTools}
        name={name}
        onClose={onClose}
        settings={settings}
      />
    ))
    .with('clone', () => (
      <CloneAgent agent={agent} name={name} onClose={onClose} settings={settings} />
    ))
    .with('retire', 'set-default', (action) => (
      <AgentAction action={action} agent={agent} name={name} onClose={onClose} />
    ))
    .exhaustive();
}
