import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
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
  '& dd': { overflowWrap: 'anywhere', _phone: { marginBottom: '2' } },
});

export function AgentAccess(props: AgentAccessProps): ReactNode {
  const settings = props.settings;

  return (
    <dl className={details}>
      {props.showPreferences === true ? (
        <>
          <dt>Preferred model</dt>
          <dd>{settings.model ?? 'The usual model'}</dd>
          <dt>Memory</dt>
          <dd>{settings.memory ? 'On' : 'Off'}</dd>
        </>
      ) : null}
      <dt>Tools</dt>
      <dd>{settings.usesDefaultTools === true ? 'Every tool' : formatSelection(settings.tools)}</dd>
      <dt>Connected accounts</dt>
      <dd>{formatSelection(settings.accounts)}</dd>
      <dt>Skills</dt>
      <dd>{formatSelection(settings.skills)}</dd>
      <dt>Places</dt>
      <dd>{formatSelection(settings.places, 'External places need approval or a rule')}</dd>
    </dl>
  );
}

function formatSelection(values: readonly string[] | undefined, empty = 'None'): string {
  return values === undefined ? 'Usual access' : values.join(', ') || empty;
}
