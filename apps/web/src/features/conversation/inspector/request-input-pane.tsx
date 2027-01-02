import {
  CodeBlock,
  ListHeading,
  Loading,
  Note,
  Select,
  Stack,
  TextLink,
} from '@heynixie/design-system';
import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { formatOutsideText } from '../../../system/text/format-outside-text.ts';
import { buildThreadPath } from '../threads/build-thread-path.ts';
import { toMessageAnchor } from '../to-message-anchor.ts';
import type { Message, ThreadID } from '../types.ts';
import type { InspectedInput, InspectionSelection, ReadInspectedInput } from './types.ts';

interface RequestInputPaneProps {
  readonly selection: InspectionSelection;
  readonly read: ReadInspectedInput;
  readonly threadID: ThreadID;
  readonly messages: readonly Message[] | undefined;
  readonly onPick: (turnID: string, requestID: string) => void;
  readonly turnOutcome?: string | undefined;
}

type InputRead =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'read'; readonly input: InspectedInput };

const sourceLabels = { copy: 'Saved', reconstructed: 'Reconstructed', unavailable: 'Unavailable' };

export function RequestInputPane(props: RequestInputPaneProps): ReactNode {
  const selection = props.selection;
  const read = props.read;
  const [result, setResult] = useState<InputRead>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();

    const readInput = async (): Promise<void> => {
      const settled = await toSettledResult(read(selection, controller.signal));

      if (!controller.signal.aborted) {
        const input = settled.status === 'fulfilled' ? settled.value : null;

        const next =
          input === null ? { kind: 'unavailable' as const } : { kind: 'read' as const, input };

        setResult(next);
      }
    };

    void readInput();

    return () => {
      controller.abort();
    };
  }, [read, selection]);

  if (result.kind === 'loading') {
    return <Loading>Loading model input…</Loading>;
  }

  if (result.kind === 'unavailable') {
    return <Note role="status">Model input unavailable.</Note>;
  }

  const input = result.input;
  const request = input.requests.find((item) => item.requestID === input.requestID);
  const later = input.laterPeerMessages;

  if (request === undefined) {
    return <Note role="status">Model input unavailable.</Note>;
  }

  return (
    <Stack>
      <ListHeading
        detail={`${request.provider} ${request.model}`}
        level={3}
        size="label"
        title={input.agent}
      />
      {input.requests.length === 1 ? (
        <Note>
          {request.purpose === 'compaction' ? 'Summary' : 'Request'} {request.outcome}.
        </Note>
      ) : (
        <Select
          label="Request"
          onChange={(event) => {
            props.onPick(input.turnID, event.target.value);
          }}
          value={input.requestID}
        >
          {input.requests.map((item, index) => (
            <option key={item.requestID} value={item.requestID}>
              {index + 1} of {input.requests.length} ·{' '}
              {item.purpose === 'compaction' ? 'Summary' : 'Turn'} · {item.outcome}
            </option>
          ))}
        </Select>
      )}
      {props.turnOutcome === undefined ? null : <p>{props.turnOutcome}</p>}
      <div>
        <ListHeading level={4} size="label" title={sourceLabels[input.source]} />
        {input.gaps.length === 0 ? null : (
          <ul aria-label="Gaps in model input">
            {input.gaps.map((gap) => (
              <li key={gap}>
                <Note>{gap}</Note>
              </li>
            ))}
          </ul>
        )}
      </div>
      {input.body === null ? null : <CodeBlock label="Full model request">{input.body}</CodeBlock>}
      {later === undefined || later.messageIDs.length === 0 ? null : (
        <section aria-label="Peer messages that arrived after this request started">
          <ListHeading
            level={4}
            size="label"
            title="Peer messages that arrived after this request started"
          />
          <ul>
            {later.messageIDs.map((messageID) => {
              const message =
                later.threadID === props.threadID
                  ? props.messages?.find((item) => item.messageID === messageID)
                  : undefined;

              const text = message?.state === 'present' ? formatOutsideText(message.text) : '';

              const href =
                message?.state === 'present'
                  ? `#${toMessageAnchor(messageID)}`
                  : `${buildThreadPath(later.threadID)}?message=${encodeURIComponent(messageID)}`;

              return (
                <li key={messageID}>
                  <TextLink href={href}>{text || `Message ${messageID}`}</TextLink>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </Stack>
  );
}
