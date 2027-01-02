import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionContents } from '../../../system/activity/action-contents.tsx';
import { formatToolOutcome } from './format-tool-outcome.ts';
import type { PlacedTool } from './types.ts';

export interface ToolItemProps {
  readonly tool: PlacedTool;
  readonly order?: number;
  readonly transcript?: ReactNode;
  readonly expanded?: boolean;
  readonly onExpand?: (open: boolean) => void;
}

const row = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: '2',
  minHeight: '44px',
  paddingBlock: '2',
  width: 'full',
  textAlign: 'start',
  overflowWrap: 'anywhere',
  '&:is(button)': {
    cursor: 'pointer',
    _hover: { color: 'link' },
    _after: {
      content: '""',
      flexShrink: '0',
      width: '8px',
      height: '8px',
      marginInlineStart: 'auto',
      marginInlineEnd: '1',
      borderBlockStartWidth: '2px',
      borderInlineEndWidth: '2px',
      borderColor: 'textMuted',
      transform: 'rotate(45deg)',
    },
    _expanded: { _after: { transform: 'rotate(135deg)' } },
  },
});

const number = css({
  display: 'inline-grid',
  placeItems: 'center',
  flexShrink: '0',
  minWidth: '23px',
  minHeight: '23px',
  paddingInline: '1',
  textStyle: 'noteStrong',
  fontVariantNumeric: 'tabular-nums',
  backgroundColor: 'bright.sky',
  color: 'text.onBright',
  borderWidth: 'thin',
  borderRadius: '8px',
  borderColor: 'border.block',
  _before: { content: 'attr(data-order)' },
  '&[data-failed]': {
    backgroundColor: 'transparent',
    borderStyle: 'dashed',
    borderColor: 'textMuted',
    color: 'text',
  },
});

const detail = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '2',
  paddingBlockEnd: '3',
  '& section[aria-label] > p:first-child': { textStyle: 'noteStrong' },
  '& pre': { borderRadius: 'block', padding: '3', fontSize: 'sm', userSelect: 'text' },
});

// One tool of a turn. It opens in place to what it was given and what came back, which loads only
// then. The transcript keeps the words of calls such as tool searches that began no action.
export function ToolItem(props: ToolItemProps): ReactNode {
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = props.expanded ?? localOpen;
  const setOpen = props.onExpand ?? setLocalOpen;
  const actionID = props.tool.actionID;
  const result = props.tool.record?.result ?? props.tool.outcome;
  const searched = props.tool.name === 'tool_search' && result === 'done';

  const label = (
    <>
      {props.order === undefined ? null : (
        <span
          aria-hidden="true"
          className={number}
          data-order={props.order}
          data-failed={result === 'failed' || undefined}
        />
      )}
      <span>
        {props.tool.change?.label ??
          (searched ? 'Searched for a tool' : formatToolOutcome(props.tool))}
      </span>
    </>
  );

  if (actionID === null && props.transcript === undefined) {
    return (
      <li>
        <div className={row}>{label}</div>
      </li>
    );
  }

  return (
    <li>
      <button
        aria-expanded={isOpen}
        className={row}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {label}
      </button>
      {isOpen ? (
        <div className={detail}>
          {props.tool.change?.details}
          {actionID === null ? (
            props.transcript
          ) : (
            <ActionContents
              actionID={actionID}
              toolName={props.tool.name}
              operation={props.tool.record?.operation}
              offersForget
              shows="input-and-result"
            />
          )}
        </div>
      ) : null}
    </li>
  );
}
