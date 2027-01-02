import { Badge, FactList, Inline } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { use } from 'react';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import type { AgentSettings } from './types.ts';

interface AgentAccessProps {
  readonly settings: AgentSettings;
  readonly showPreferences?: boolean;
}

export function AgentAccess(props: AgentAccessProps): ReactNode {
  const settings = props.settings;
  const directory = use(AgentDirectoryContext);

  const preferences = [
    { label: 'Preferred model', value: settings.model ?? directory.defaultModel },
    { label: 'Memory', value: settings.memory ? 'On' : 'Off' },
  ];

  return (
    <FactList
      facts={[
        ...(props.showPreferences === true ? preferences : []),
        {
          label: 'Tools',
          value:
            settings.usesDefaultTools === true ? 'Every tool' : renderSelection(settings.tools),
        },
        { label: 'Connected accounts', value: renderSelection(settings.accounts) },
        { label: 'Skills', value: renderSelection(settings.skills) },
        {
          label: 'Places',
          value: renderSelection(settings.places, 'External places need approval or a rule'),
        },
      ]}
    />
  );
}

function renderSelection(values: readonly string[] | undefined, empty = 'None'): ReactNode {
  if (values === undefined) {
    return 'Default access';
  }

  return values.length === 0 ? (
    empty
  ) : (
    <Inline>
      {values.map((value) => (
        <Badge key={value} tone="plain">
          {value}
        </Badge>
      ))}
    </Inline>
  );
}
