import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { use } from 'react';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import type { AgentSettings } from './types.ts';

interface AgentAccessProps {
  readonly settings: AgentSettings;
  readonly showPreferences?: boolean;
}

const details = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) minmax(0,2fr)' },
  gap: { base: '1', md: '3' },
  textStyle: 'listDetail',
  paddingInline: '3',
  paddingBlock: '2',
  '& dt': { color: 'text.muted', textStyle: 'noteStrong' },
  '& dd': {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '1.5',
    overflowWrap: 'anywhere',
    _phone: { marginBottom: '2' },
  },
  '& dd span': {
    backgroundColor: 'bg.slip',
    borderRadius: 'panelField',
    paddingInline: '2',
    paddingBlock: '1',
    textStyle: 'note',
  },
});

export function AgentAccess(props: AgentAccessProps): ReactNode {
  const settings = props.settings;
  const directory = use(AgentDirectoryContext);

  return (
    <dl className={details}>
      {props.showPreferences === true ? (
        <>
          <dt>Preferred model</dt>
          <dd>{settings.model ?? directory.defaultModel}</dd>
          <dt>Memory</dt>
          <dd>{settings.memory ? 'On' : 'Off'}</dd>
        </>
      ) : null}
      <dt>Tools</dt>
      <dd>{settings.usesDefaultTools === true ? 'Every tool' : renderSelection(settings.tools)}</dd>
      <dt>Connected accounts</dt>
      <dd>{renderSelection(settings.accounts)}</dd>
      <dt>Skills</dt>
      <dd>{renderSelection(settings.skills)}</dd>
      <dt>Places</dt>
      <dd>{renderSelection(settings.places, 'External places need approval or a rule')}</dd>
    </dl>
  );
}

function renderSelection(values: readonly string[] | undefined, empty = 'None'): ReactNode {
  if (values === undefined) {
    return 'Default access';
  }

  return values.length === 0 ? empty : values.map((value) => <span key={value}>{value}</span>);
}
