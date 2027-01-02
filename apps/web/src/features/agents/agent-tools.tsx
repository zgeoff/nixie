import type { ReactNode } from 'react';
import { use } from 'react';
import { AccessChecklist } from './access-checklist.tsx';
import { AgentDirectoryContext } from './agent-directory-context.ts';
import { parseToolNames } from './parse-tool-names.ts';

interface AgentToolsProps {
  readonly value: string;
  readonly onChange: (next: string) => void;
}

export function AgentTools(props: AgentToolsProps): ReactNode {
  const directory = use(AgentDirectoryContext);

  return (
    <AccessChecklist
      label="Find a tool"
      choices={directory.tools.map((name) => ({
        value: name,
        label: name,
        group: formatGroup(name),
      }))}
      selected={parseToolNames(props.value)}
      hasList
      allowExactName={!directory.hasAllTools}
      onChange={props.onChange}
    />
  );
}

function formatGroup(tool: string): string {
  const [prefix] = tool.split(/[._]/u);

  if (prefix === undefined || prefix === '' || prefix === tool) {
    return 'Other tools';
  }

  return prefix.slice(0, 1).toUpperCase() + prefix.slice(1);
}
