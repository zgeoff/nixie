import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { ActionContents } from '../../../system/activity/action-contents.tsx';
import { formatToolOutcome } from './format-tool-outcome.ts';
import type { PlacedTool } from './types.ts';

export interface ToolItemProps {
  readonly tool: PlacedTool;
}

const opener = css({
  cursor: 'pointer',
  textAlign: 'start',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
  _hover: { textDecoration: 'underline' },
});

// One tool of a turn. It opens in place to what it was given and what came back, which loads only
// then. A tool that began no action has neither.
export function ToolItem(props: ToolItemProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const actionID = props.tool.actionID;
  const words = formatToolOutcome(props.tool);

  if (actionID === null) {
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
      {isOpen ? (
        <ActionContents
          actionID={actionID}
          operation={props.tool.record?.operation}
          offersForget
          shows="input-and-result"
        />
      ) : null}
    </li>
  );
}
