import { css } from '@heynixie/design-system/css';
import { toSettledResult } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { pageStyles } from '../../../system/shell/page-styles.ts';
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
  backgroundColor: 'surface',
  borderRadius: 'panelField',
  borderColor: 'border',
  borderWidth: '1px',
  padding: '3',
  fontSize: 'sm',
  lineHeight: '1.65',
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
    <div
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: '3',
        overflowWrap: 'anywhere',
      })}
    >
      <h3 className={css({ textStyle: 'menuPlace' })}>
        {input.agent}{' '}
        <span className={css({ color: 'textMuted', fontWeight: 'normal' })}>
          · {request.provider} {request.model}
        </span>
      </h3>
      {input.requests.length === 1 ? (
        <p className={css({ fontSize: 'sm', color: 'textMuted' })}>
          {request.purpose === 'compaction' ? 'Summary' : 'Request'} {request.outcome}.
        </p>
      ) : (
        <label className={css({ display: 'grid', gap: '1', fontSize: 'sm' })}>
          Request
          <select
            className={pageStyles.select}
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
      )}
      {props.turnOutcome === undefined ? null : <p>{props.turnOutcome}</p>}
      <div
        className={css({
          display: 'grid',
          gap: '1',
          borderInlineStartWidth: '3px',
          borderColor: 'bright.sky',
          paddingInlineStart: '3',
          fontSize: 'sm',
        })}
      >
        <h4 className={css({ fontWeight: 'bold' })}>{sourceLabels[input.source]}</h4>
        {input.gaps.length === 0 ? null : (
          <ul
            aria-label="Gaps in model input"
            className={css({ color: 'textMuted', display: 'grid', gap: '1' })}
          >
            {input.gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        )}
      </div>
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
                  <a className={pageStyles.link} href={href}>
                    {text || `Message ${messageID}`}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
