import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { runRead } from '../act/run-read.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { AfterForgetLines } from '../forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../forget/constants.ts';
import { PrivateWordsControl } from '../private-words/private-words-control.tsx';
import { usePrivateWords } from '../private-words/use-private-words.ts';
import { ClippedText } from '../text/clipped-text.tsx';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionForgetControl } from './action-forget-control.tsx';
import type { Contents } from './format-action-contents.ts';
import { formatActionContents } from './format-action-contents.ts';
import { hasPrivateContents } from './has-private-contents.ts';
import { pickCurrentOpening } from './pick-current-opening.ts';

export interface ActionContentsProps {
  readonly actionID: string;

  // An approval card shows the input alone, since the card says how the action ended.
  readonly shows: 'input' | 'input-and-result';

  // The conversation alone lets you forget what a tool was given and what came back.
  readonly offersForget?: boolean;
}

const contents = css({ display: 'flex', flexDirection: 'column', gap: '3', minWidth: '0' });
const muted = css({ color: 'textMuted' });

// What one action was given and what came back, with private words closed until you open them. It
// reads as it mounts and keeps nothing once it goes. A failed read hides what came before it, since
// a forget may have been what set it off.
export function ActionContents(props: ActionContentsProps): ReactNode {
  const nixie = useNixieClient();
  const words = usePrivateWords(props.actionID, null);
  const input = { actionID: props.actionID };

  // It stays here because the read starts over on a forget, which takes the control away.
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  // Taking the signal before the read starts lets a part that closes cancel it. Without that, the
  // cache keeps the words it held until the read ends, and the next opening would show them.
  const read = useQuery({
    queryKey: [...buildOperationKey('kernel.result'), input],
    queryFn: async (context) => {
      const signal = context.signal;

      const contentsRead = await runRead(nixie, 'kernel.result', input);

      signal.throwIfAborted();

      return contentsRead;
    },
    gcTime: 0,
  });

  // An action that you approved keeps its asked result until it ends. Only its record says that no
  // card waits any more.
  const isAsked = props.shows === 'input-and-result' && read.data?.result?.kind === 'asked';

  const record = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', input),
    enabled: isAsked,

    // What an earlier opening read may say that the card still waits.
    staleTime: 0,
  });

  const isWaiting = isAsked && record.isSuccess && record.data.records[0]?.result === 'asked';

  if (read.isError) {
    return (
      <p role="alert">
        This did not load. {describeRequestError(read.error)}{' '}
        <button
          onClick={() => {
            void read.refetch();
          }}
          type="button"
        >
          Load it again
        </button>
      </p>
    );
  }

  if (read.data === undefined || (isAsked && !record.isFetchedAfterMount)) {
    return <p className={muted}>Loading…</p>;
  }

  const isPrivate = hasPrivateContents(read.data);
  const opened = isPrivate ? pickCurrentOpening(words.opened, read.data) : null;
  const held = opened ?? read.data;
  const standing = isAsked && !isWaiting ? { ...held, result: null } : held;
  const shown = formatActionContents(standing, opened !== null);

  return (
    <div className={contents}>
      {isPrivate ? <PrivateWordsControl words={{ ...words, opened }} /> : null}
      <ContentsSection contents={shown.input} title="Input" />
      {props.shows === 'input' ? null : <ContentsSection contents={shown.result} title="Result" />}
      {props.offersForget === true && read.data.input.kind !== 'forgotten' ? (
        <ActionForgetControl
          actionID={props.actionID}
          onForgotten={(mayLeaveQuotes) => {
            setForgotten({ mayLeaveQuotes });
          }}
          opened={opened}
        />
      ) : null}
      {forgotten?.mayLeaveQuotes === true ? (
        <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p>
      ) : null}
      {forgotten === null ? null : <AfterForgetLines />}
    </div>
  );
}

interface ContentsSectionProps {
  readonly title: string;
  readonly contents: Contents;
}

const title = css({ fontWeight: 'semibold' });

function ContentsSection(props: ContentsSectionProps): ReactNode {
  return (
    <section aria-label={props.title}>
      <p className={title}>{props.title}</p>
      {props.contents.kind === 'sentence' ? (
        <p>{props.contents.text}</p>
      ) : (
        props.contents.parts.map((part) => (
          <div key={part.label ?? ''}>
            {part.label === null ? null : <p className={muted}>{part.label}</p>}
            {part.text === '' ? <p className={muted}>empty</p> : <ClippedText text={part.text} />}
          </div>
        ))
      )}
    </section>
  );
}
