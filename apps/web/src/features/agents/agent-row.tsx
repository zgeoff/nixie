import {
  ActionMenu,
  Badge,
  Disclosure,
  Inline,
  Notice,
  Pressable,
  Row,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { use, useState } from 'react';
import { match } from 'ts-pattern';
import { PressLink } from '../../system/links/press-link.ts';
import { AgentAccess } from './agent-access.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import { CloneAgent } from './clone-agent.tsx';
import { DefaultAgent } from './default-agent.tsx';
import { EditAgent } from './edit-agent.tsx';
import { RetireAgent } from './retire-agent.tsx';
import type { AgentSettings, ListedAgent } from './types.ts';

type AgentControl = 'edit' | 'clone' | 'retire' | 'set-default';

const labels: Readonly<Record<AgentControl, string>> = {
  edit: 'Edit',
  clone: 'Clone',
  retire: 'Retire',
  'set-default': 'Make default',
};

interface AgentRowProps {
  readonly matches: boolean;
  readonly agent: ListedAgent;
  readonly defaultAgentID: string | null;
}

const initial = css({
  alignItems: 'center',
  backgroundColor: 'bg.raised',
  borderColor: 'border.slip',
  borderWidth: 'thin',
  borderRadius: 'panelField',
  boxShadow: '3px 3px 0 {colors.bg.slip}',
  '&[data-default]': {
    backgroundColor: 'bright.sky',
    color: 'text.onBright',
    borderColor: 'border.block',
  },
  display: 'flex',
  flexShrink: '0',
  fontFamily: 'name',
  textStyle: 'panelTitle',
  fontWeight: 'semibold',
  height: '11',
  justifyContent: 'center',
  width: '11',
  _before: { content: 'attr(data-initial)' },
});

// How an agent that isn't working stands
const states = { active: null, held: 'Unavailable', retired: 'Retired' } as const;

export function AgentRow(props: AgentRowProps): ReactNode {
  const [open, setOpen] = useState<AgentControl | null>(null);
  const agent = props.agent;
  const name = agent.name ?? 'Unnamed agent';
  const isDefault = agent.agentID === props.defaultAgentID;
  const controls = pickControls(agent, isDefault);
  const settings = pickSettings(agent);
  const withheld = agent.withheldOperations ?? [];
  const directory = use(AgentDirectoryContext);

  // A hidden row draws no buttons, so that the focus never goes back to one.
  const isBare = !props.matches || controls.length === 0;
  const state = isDefault ? 'Default' : states[agent.state];

  const close = (): void => {
    setOpen(null);
  };

  return (
    <Row
      aria-label={name}
      end={
        isBare ? null : (
          <>
            {directory.instructionsPage === undefined ? null : (
              <PressLink
                kind="plain"
                label="Instructions"
                search={{ agentID: agent.agentID }}
                size="small"
                to={directory.instructionsPage}
              />
            )}
            <Pressable
              aria-label={`Edit ${name}`}
              kind="plain"
              label="Edit"
              onClick={() => {
                setOpen('edit');
              }}
              size="small"
            />
            <ActionMenu
              items={controls
                .filter((control) => control !== 'edit')
                .map((control) => ({
                  label: labels[control],
                  onSelect: () => {
                    setOpen(control);
                  },
                }))}
              label={`Actions for ${name}`}
            />
          </>
        )
      }
      facts={
        settings === null ? null : (
          <Inline gap="loose">
            <span>{settings.model ?? directory.defaultModel}</span>
            <span>{formatToolCount(settings)}</span>
            <span>Auto memory {settings.memory ? 'on' : 'off'}</span>
          </Inline>
        )
      }
      hidden={!props.matches}
      lead={
        <span
          aria-hidden="true"
          className={initial}
          data-default={isDefault || undefined}
          data-initial={new Intl.Segmenter().segment(name).containing(0)?.segment}
        />
      }
      mark={state === null ? null : <Badge tone="plain">{state}</Badge>}
      title={name}
      titleLevel={2}
    >
      {withheld.length > 0 ? (
        <Notice tone="yellow">
          Review the tools that are now off for this agent. {withheld.join(', ')}
        </Notice>
      ) : null}
      {open === null || settings === null ? null : (
        <AgentControlForm
          agent={agent}
          name={name}
          onClose={close}
          settings={settings}
          shown={open}
        />
      )}
      {settings !== null && agent.state === 'active' ? (
        <Disclosure label="Review access">
          <AgentAccess settings={settings} />
        </Disclosure>
      ) : null}
    </Row>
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

function formatToolCount(settings: AgentSettings): string {
  const count = settings.tools.length;

  return settings.usesDefaultTools
    ? 'All tools'
    : `${String(count)} ${count === 1 ? 'tool' : 'tools'}`;
}

interface AgentControlFormProps {
  readonly agent: ListedAgent;
  readonly name: string;
  readonly settings: AgentSettings;
  readonly onClose: () => void;
  readonly shown: AgentControl;
}

function AgentControlForm(props: AgentControlFormProps): ReactNode {
  const { shown, settings, ...action } = props;

  return match(shown)
    .with('edit', () => <EditAgent {...action} settings={settings} />)
    .with('clone', () => <CloneAgent {...action} settings={settings} />)
    .with('retire', () => <RetireAgent {...action} />)
    .with('set-default', () => <DefaultAgent {...action} />)
    .exhaustive();
}
