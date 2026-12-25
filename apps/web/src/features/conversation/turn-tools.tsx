import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ActionContents } from '../../system/activity/action-contents.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatCall } from './format-call.ts';
import type { EndedCall, EndedTurn } from './types.ts';

export interface TurnToolsProps {
  readonly turn: EndedTurn;
}

// Each tool of a turn. The previews name no action, so nixie's own record of the turn says which one
// each tool began, and a tool opens once that is read.
export function TurnTools(props: TurnToolsProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'agent.turns', { threadID: CONVERSATION_THREAD_ID, sinceMs: 0 }),
  );

  const recorded = read.data?.find((turn) => turn.turnID === props.turn.turnID)?.tools;

  return (
    <>
      <ul className={css({ paddingBlock: '1', paddingInlineStart: '4' })}>
        {recorded === undefined
          ? props.turn.calls.map((call, index) => <li key={index}>{formatCall(call)}</li>)
          : recorded.map((tool, index) => (
              <ToolItem
                actionID={tool.actionID}
                call={{ name: tool.name, outcome: tool.outcome ?? 'unseen' }}
                key={index}
              />
            ))}
      </ul>
      {read.isError ? (
        <p role="alert">
          What these tools did can't be opened. {describeRequestError(read.error)}{' '}
          <button
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
    </>
  );
}

interface ToolItemProps {
  readonly call: EndedCall;

  // null for a tool that began no action, which holds nothing to open
  readonly actionID: string | null;
}

const opener = css({
  cursor: 'pointer',
  textAlign: 'start',
  _before: { content: '"▸ "' },
  _expanded: { _before: { content: '"▾ "' } },
  _hover: { textDecoration: 'underline' },
});

// What a tool was given and what came back load only once you open it.
function ToolItem(props: ToolItemProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const words = formatCall(props.call);

  if (props.actionID === null) {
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
        <ActionContents actionID={props.actionID} offersForget shows="input-and-result" />
      ) : null}
    </li>
  );
}
