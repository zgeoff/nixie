import type { ReactNode } from 'react';
import { ActionContents } from '../../../system/activity/action-contents.tsx';
import { ToolRow } from '../../../system/activity/tool-row.tsx';
import { formatToolOutcome } from './format-tool-outcome.ts';
import { pickToolTone } from './pick-tool-tone.ts';
import type { PlacedTool } from './types.ts';

export interface ToolItemProps {
  readonly tool: PlacedTool;
  readonly order?: number;
  readonly transcript?: ReactNode;
  readonly expanded?: boolean;
  readonly onExpand?: (open: boolean) => void;
}

// One tool of a turn. It opens to what it was given and what came back, which loads only then. The
// transcript keeps the words of calls such as tool searches that began no action.
export function ToolItem(props: ToolItemProps): ReactNode {
  const tool = props.tool;
  const result = tool.record?.result ?? tool.outcome;
  const isSearch = tool.name === 'tool_search' && result === 'done';

  const contents =
    tool.actionID === null ? (
      props.transcript
    ) : (
      <ActionContents
        actionID={tool.actionID}
        toolName={tool.name}
        operation={tool.record?.operation}
        offersForget
        shows="input-and-result"
      />
    );

  return (
    <ToolRow
      isOpen={props.expanded}
      label={tool.change?.label ?? (isSearch ? 'Searched for a tool' : formatToolOutcome(tool))}
      onToggle={props.onExpand}
      order={props.order}
      tone={pickToolTone(tool)}
    >
      {contents === undefined ? undefined : (
        <>
          {tool.change?.details}
          {contents}
        </>
      )}
    </ToolRow>
  );
}
