import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionContents } from '../../system/activity/action-contents.tsx';
import type { TaskTurn } from './types.ts';

export interface TurnToolProps {
  readonly tool: TaskTurn['tools'][number];
}

const opener = css({
  cursor: 'pointer',
  textAlign: 'start',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
  _hover: { textDecoration: 'underline' },
});

// One tool of a turn, and how it ended. What it was given and what came back load only once you open
// it. A tool that began no action holds nothing to open.
export function TurnTool(props: TurnToolProps): ReactNode {
  const tool = props.tool;
  const [isOpen, setOpen] = useState(false);
  const words = `${tool.name} — ${tool.outcome ?? 'at work'}`;

  if (tool.actionID === null) {
    return <li>{words}</li>;
  }

  return (
    <li>
      <button
        aria-expanded={isOpen}
        className={opener}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {words}
      </button>
      {isOpen ? <ActionContents actionID={tool.actionID} shows="input-and-result" /> : null}
    </li>
  );
}
