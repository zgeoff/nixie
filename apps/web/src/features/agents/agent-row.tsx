import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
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
  borderColor: 'border.hairline',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '4',
  justifyContent: 'space-between',
  paddingBlock: '5',
});

const initial = css({
  alignItems: 'center',
  backgroundColor: 'bg.slip',
  borderRadius: '2xl',
  display: 'flex',
  flexShrink: '0',
  fontFamily: 'name',
  textStyle: 'panelTitle',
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
  gap: '10px',
});

export function AgentRow(props: AgentRowProps): ReactNode {
  const [open, setOpen] = useState<AgentControl | null>(null);
  const agent = props.agent;
  const name = agent.name ?? 'Unnamed agent';
  const isDefault = agent.agentID === props.defaultAgentID;
  const controls = pickControls(agent, isDefault);
  const shown = open !== null && controls.includes(open) ? open : null;
  const settings = pickSettings(agent);
  const withheld = agent.withheldOperations ?? [];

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
              <span
                className={css({
                  textStyle: 'noteStrong',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  _before: {
                    content: "''",
                    width: '17px',
                    height: '11px',
                    backgroundColor: 'bright.sky',
                    borderRadius: 'block',
                    borderWidth: 'picture',
                    borderColor: 'border.block',
                  },
                })}
              >
                Default
              </span>
            ) : null}
            {agent.state === 'retired' ? <span className={pageStyles.muted}>Retired</span> : null}
            {agent.state === 'held' ? <span className={pageStyles.muted}>Unavailable</span> : null}
          </div>
          {withheld.length > 0 ? (
            <p role="alert">
              Review the tools that are now off for this agent. {withheld.join(', ')}
            </p>
          ) : null}
          {settings === null ? null : (
            <p className={css({ color: 'text.muted', textStyle: 'listDetail', marginTop: '5px' })}>
              {formatAgentSummary(settings)}
            </p>
          )}
        </div>
      </div>
      {shown === null ? (
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '22px',
            paddingBlock: '8px',
            _phone: { columnGap: '20px', rowGap: '24px' },
          })}
        >
          {controls.map((control) => {
            const label = labels[control];

            const onClick = () => {
              setOpen(control);
            };

            const accessible = `${label} ${name}`;

            return control === 'edit' ? (
              <Pressable
                key={control}
                aria-label={accessible}
                kind="plain"
                size="medium"
                label={label}
                onClick={onClick}
              />
            ) : (
              <TextAction key={control} aria-label={accessible} size="quiet" onClick={onClick}>
                {label}
              </TextAction>
            );
          })}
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
      {shown === null && settings !== null && agent.state === 'active' ? (
        <Disclosure label="Review access" className={css({ flexBasis: 'full', minWidth: '0' })}>
          <dl
            className={css({
              display: 'grid',
              gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) minmax(0,2fr)' },
              gap: '10px',
              textStyle: 'listDetail',
              marginTop: '10px',
              '& dt': { color: 'text.muted' },
              '& dd': { overflowWrap: 'anywhere' },
            })}
          >
            <dt>Tools</dt>
            <dd>{settings.usesDefaultTools ? 'All tools' : formatAccess(settings.tools)}</dd>
            <dt>Connected accounts</dt>
            <dd>{formatAccess(settings.accounts)}</dd>
            <dt>Skills</dt>
            <dd>{formatAccess(settings.skills)}</dd>
            <dt>Places</dt>
            <dd>{formatAccess(settings.places)}</dd>
          </dl>
        </Disclosure>
      ) : null}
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

function formatAccess(values: readonly string[] | undefined): string {
  if (values === undefined) {
    return 'Usual access';
  }

  return values.length === 0 ? 'None' : values.join(', ');
}
