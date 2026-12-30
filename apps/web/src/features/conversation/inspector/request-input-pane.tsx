import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../../styled-system/css';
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

const bodyText = css({
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  userSelect: 'text',
});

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
    return <p role="status">Loading model input…</p>;
  }

  if (result.kind === 'unavailable') {
    return <p role="status">Model input unavailable.</p>;
  }

  const input = result.input;
  const request = input.requests.find((item) => item.requestID === input.requestID);
  const later = input.laterPeerMessages;

  if (request === undefined) {
    return <p role="status">Model input unavailable.</p>;
  }

  return (
    <>
      <h3>
        {input.agent} · {request.provider} {request.model}
      </h3>
      <label>
        Request{' '}
        <select
          value={input.requestID}
          onChange={(event) => {
            props.onPick(input.turnID, event.target.value);
          }}
        >
          {input.requests.map((item, index) => (
            <option key={item.requestID} value={item.requestID}>
              {index + 1} of {input.requests.length} ·{' '}
              {item.purpose === 'compaction' ? 'Summary' : 'Turn'} · {item.outcome}
            </option>
          ))}
        </select>
      </label>
      {props.turnOutcome === undefined ? null : <p>{props.turnOutcome}</p>}
      <p>Request {request.outcome}.</p>
      <h4>{sourceLabels[input.source]}</h4>
      {input.gaps.length === 0 ? null : (
        <ul aria-label="Gaps in model input">
          {input.gaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      )}
      {input.body === null ? null : (
        <pre aria-label="Full model request" className={bodyText}>
          {input.body}
        </pre>
      )}
      {later === undefined || later.messageIDs.length === 0 ? null : (
        <section aria-label="Peer messages that arrived after this request started">
          <h4>Peer messages that arrived after this request started</h4>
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
                  <a href={href}>{text || `Message ${messageID}`}</a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
