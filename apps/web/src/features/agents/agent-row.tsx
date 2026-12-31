import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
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

const rosterRow = css({
  alignItems: 'center',
  borderBottomWidth: '1px',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4',
  justifyContent: 'space-between',
  paddingBlock: '5',
});

const initial = css({
  alignItems: 'center',
  backgroundColor: 'slip',
  borderRadius: '2xl',
  display: 'flex',
  flexShrink: '0',
  fontFamily: 'name',
  fontSize: 'xl',
  fontWeight: 'semibold',
  height: '12',
  justifyContent: 'center',
  width: '12',
  _before: { content: 'attr(data-initial)' },
});

const actions = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
});

const secondaryAction = css({
  borderRadius: 'full',
  color: 'textMuted',
  fontFamily: 'name',
  fontWeight: 'semibold',
  paddingBlock: '2',
  paddingInline: '3',
  _hover: { backgroundColor: 'slip', color: 'text' },
});

export function AgentRow(props: AgentRowProps): ReactNode {
  const [open, setOpen] = useState<AgentControl | null>(null);
  const agent = props.agent;
  const name = agent.name ?? 'Unnamed agent';
  const isDefault = agent.agentID === props.defaultAgentID;
  const controls = pickControls(agent, isDefault);
  const shown = open !== null && controls.includes(open) ? open : null;
  const settings = pickSettings(agent);

  const close = (): void => {
    setOpen(null);
  };

  return (
    <li aria-label={name} className={rosterRow}>
      <div className={css({ alignItems: 'center', display: 'flex', gap: '4', minWidth: '0' })}>
        <span
          aria-hidden="true"
          className={initial}
          data-initial={new Intl.Segmenter().segment(name).containing(0)?.segment}
        />
        <div className={css({ minWidth: '0' })}>
          <div className={actions}>
            <h2 className={css({ fontSize: 'xl' })}>{name}</h2>
            {isDefault ? (
              <span className={css({ color: 'link', fontSize: 'sm' })}>Default</span>
            ) : null}
            {agent.state === 'retired' ? <span className={pageStyles.muted}>Retired</span> : null}
            {agent.state === 'held' ? <span className={pageStyles.muted}>Unavailable</span> : null}
          </div>
          {settings === null ? null : (
            <p className={pageStyles.muted}>{formatAgentSummary(settings)}</p>
          )}
        </div>
      </div>
      {shown === null ? (
        <div className={actions}>
          {controls.map((control) => (
            <button
              aria-label={`${labels[control]} ${name}`}
              className={control === 'edit' ? pageStyles.button : secondaryAction}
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

function formatAgentSummary(settings: AgentSettings): string {
  const count = settings.tools.length;

  const tools = settings.usesDefaultTools
    ? 'All tools'
    : `${String(count)} ${count === 1 ? 'tool' : 'tools'}`;

  return `${settings.model ?? 'Usual model'} · ${tools} · Auto memory ${settings.memory ? 'on' : 'off'}`;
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
