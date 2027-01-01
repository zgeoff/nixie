import type { ReactNode } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { AgentAccess } from './agent-access.tsx';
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
  readonly matches: boolean;
  readonly agent: ListedAgent;
  readonly defaultAgentID: string | null;
  readonly availableTools: readonly string[];
}

const rosterRow = css({
  '&[hidden]': { display: 'none' },
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: '2',
  paddingBlock: '4',
  overflowWrap: 'anywhere',
});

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

const actions = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '10px',
});

export function AgentRow(props: AgentRowProps): ReactNode {
  const [open, setOpen] = useState<AgentControl | null>(null);
  const row = useRef<HTMLLIElement>(null);
  const previous = useRef<AgentControl | null>(null);
  const agent = props.agent;
  const name = agent.name ?? 'Unnamed agent';
  const isDefault = agent.agentID === props.defaultAgentID;
  const controls = pickControls(agent, isDefault);
  const shown = open !== null && controls.includes(open) ? open : null;
  const settings = pickSettings(agent);

  useLayoutEffect(() => {
    const lostMatch = !props.matches && row.current?.contains(document.activeElement) === true;

    if (lostMatch || (previous.current !== null && shown === null)) {
      const opener = row.current?.querySelector<HTMLButtonElement>(
        `button[data-control="${previous.current}"]`,
      );

      if (!props.matches) {
        row.current
          ?.closest('main')
          ?.querySelector<HTMLInputElement>('input[type="search"]')
          ?.focus();
      } else if (previous.current === 'retire' || previous.current === 'set-default') {
        // The updated roster may arrive after the form closes and remove the opener.
        row.current?.focus();
      } else {
        (opener ?? row.current)?.focus();
      }
    }

    previous.current = shown;
  }, [shown, props.matches]);

  const close = (): void => {
    setOpen(null);
  };

  return (
    <li aria-label={name} className={rosterRow} ref={row} tabIndex={-1} hidden={!props.matches}>
      <div className={pageStyles.rowHeader}>
        <div
          className={css({
            alignItems: 'center',
            display: 'flex',
            gap: '3',
            minWidth: '0',
            flex: '1 1 17rem',
          })}
        >
          <span
            aria-hidden="true"
            className={initial}
            data-default={isDefault || undefined}
            data-initial={new Intl.Segmenter().segment(name).containing(0)?.segment}
          />
          <div className={css({ minWidth: '0' })}>
            <div className={actions}>
              <h2
                className={css({ textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } })}
              >
                {name}
              </h2>
              {isDefault ? (
                <span className={css({ textStyle: 'noteStrong', color: 'text.muted' })}>
                  Default
                </span>
              ) : null}
              {agent.state === 'retired' ? <span className={pageStyles.muted}>Retired</span> : null}
              {agent.state === 'held' ? (
                <span className={pageStyles.muted}>Unavailable</span>
              ) : null}
            </div>
            {settings === null ? null : (
              <p
                className={css({ color: 'text.muted', textStyle: 'listDetail', marginTop: '5px' })}
              >
                {formatAgentSummary(settings)}
              </p>
            )}
          </div>
        </div>
        {shown === null && controls.length > 0 ? (
          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              columnGap: '5',
              rowGap: '1',
              paddingBlock: '1',
              '& button': { minHeight: '44px', marginBlock: '0' },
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
                  data-control={control}
                  aria-label={accessible}
                  kind="plain"
                  size="medium"
                  label={label}
                  onClick={onClick}
                />
              ) : (
                <TextAction
                  key={control}
                  data-control={control}
                  aria-label={accessible}
                  size="quiet"
                  onClick={onClick}
                >
                  {label}
                </TextAction>
              );
            })}
          </div>
        ) : null}
      </div>
      {shown === null ? null : (
        <AgentControlForm
          agent={agent}
          availableTools={props.availableTools}
          name={name}
          onClose={close}
          shown={shown}
        />
      )}
      {shown === null && settings !== null && agent.state === 'active' ? (
        <Disclosure label="Review access">
          <AgentAccess settings={settings} />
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
