import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { runRead } from '../act/run-read.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { AfterForgetLines } from '../forget/after-forget-lines.tsx';
import { useWebModules } from '../modules/use-web-modules.ts';
import { CardFieldList } from '../questions/card-field-list.tsx';
import { ClippedText } from '../text/clipped-text.tsx';
import { ScriptText } from '../text/script-text.tsx';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionForgetControl } from './action-forget-control.tsx';
import { collectUnshownFields } from './collect-unshown-fields.ts';
import type { SummaryField } from './collect-unshown-fields.ts';
import type { Contents, ReadAction } from './format-action-contents.ts';
import { formatActionContents, formatToolInput, formatValue } from './format-action-contents.ts';

interface ActionSummary {
  readonly sentence: string;
  readonly fields: readonly SummaryField[];
}

export interface ActionContentsProps {
  readonly actionID: string;
  readonly operation?: string | undefined;
  readonly toolName?: string;

  // An approval card shows the input alone, since the card says how the action ended.
  readonly shows: 'input' | 'input-and-result';

  // What the action's record says it does, on a page that shows the sentence itself. Its lines show
  // here, apart from those that say nothing new.
  readonly summary?: ActionSummary | null;

  // The conversation alone lets you forget what a tool was given and what came back.
  readonly offersForget?: boolean;
}

const contents = css({ display: 'flex', flexDirection: 'column', gap: '3', minWidth: '0' });
const muted = css({ color: 'textMuted' });

const tool = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  textStyle: 'noteStrong',
  minWidth: '0',
});

const code = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
  minWidth: '0',
  marginInlineEnd: 'auto',
});

// What one action was given and what came back. It reads as it mounts and keeps nothing once it goes.
// A failed read hides what came before it, since a forget may have been what set it off.
export function ActionContents(props: ActionContentsProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const input = { actionID: props.actionID };

  // It stays here because the read starts over on a forget, which takes the control away.
  const [forgotten, setForgotten] = useState<true | null>(null);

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

  const standing = isAsked && !isWaiting ? { ...read.data, result: null } : read.data;
  const shown = formatActionContents(standing, props.offersForget);

  const scriptField = modules.find(
    (module) => module.javascriptInput?.operation === props.operation,
  )?.javascriptInput?.field;

  const done = standing.result?.kind === 'done' ? standing.result : null;

  // The page may hold the record a moment longer than a forgotten action keeps its words.
  const summary = read.data.input.kind === 'forgotten' ? null : (props.summary ?? null);

  const fields =
    summary === null
      ? []
      : collectUnshownFields(summary.fields, {
          sentence: summary.sentence,
          values: collectReadValues(standing),
        });

  return (
    <div className={contents}>
      {props.offersForget === true ? (
        <div className={tool}>
          <span>Tool</span>
          <code className={code}>{props.toolName ?? props.operation}</code>
          {read.data.input.kind === 'forgotten' ? null : (
            <ActionForgetControl
              actionID={props.actionID}
              onForgotten={() => {
                setForgotten(true);
              }}
            />
          )}
        </div>
      ) : null}
      <CardFieldList fields={fields} renderField={(field) => field.value} />
      <ContentsSection contents={shown.input} title="Input" scriptField={scriptField} />
      {props.shows === 'input' ? null : <ContentsSection contents={shown.result} title="Result" />}
      {props.shows === 'input-and-result' &&
        done?.sources?.map((subject) => {
          const SourceControl = modules.find(
            (module) => module.subjects?.types.includes(subject.type) === true,
          )?.SourceControl;

          return SourceControl === undefined ? null : (
            <SourceControl
              key={subject.id}
              subject={subject}
              shownBy="kernel.result"
              result={done.value}
            />
          );
        })}
      {forgotten === null ? null : <AfterForgetLines />}
    </div>
  );
}

// What an action was given and what it returned, where the log still holds them.
function collectReadValues(read: ReadAction): readonly unknown[] {
  const given = read.input.kind === 'present' ? [read.input.value] : [];

  const returned = match(read.result)
    .with({ kind: 'done' }, (done) => [done.value])
    .with({ kind: 'sent', outcome: { kind: 'done' } }, (sent) => [sent.outcome.sent])
    .otherwise(() => []);

  return [...given, ...returned];
}

interface RecordedToolProps {
  readonly name: string;
  readonly input: unknown;
  readonly result: string;
}

// Calls without actions have no kernel.result or independent Forget operation.
export function RecordedTool(props: RecordedToolProps): ReactNode {
  return (
    <div className={contents}>
      <div className={tool}>
        <span>Tool</span>
        <code className={code}>{props.name}</code>
      </div>
      <ContentsSection contents={formatToolInput(props.input)} title="Input" />
      <ContentsSection contents={formatValue(props.result)} title="Result" />
    </div>
  );
}

interface ContentsSectionProps {
  readonly title: string;
  readonly contents: Contents;
  readonly scriptField?: string | undefined;
}

const section = css({ display: 'flex', flexDirection: 'column', gap: '2', minWidth: '0' });
const title = css({ fontWeight: 'semibold' });

const field = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  gap: '1.5',
  minWidth: '0',
  '& > pre': {
    flex: '1 1 8rem',
    minWidth: '0',
    maxWidth: 'full',
    paddingBlock: '1',
    paddingInline: '2',
  },
  '& > button': { flexBasis: 'full', textAlign: 'start' },
});

const fieldLabel = css({
  color: 'textMuted',
  fontFamily: 'mono',
  fontSize: 'sm',
  overflowWrap: 'anywhere',
});

function ContentsSection(props: ContentsSectionProps): ReactNode {
  if (props.contents.kind === 'json') {
    return (
      <section aria-label={props.title} className={section}>
        <p className={title}>{props.title}</p>
        <ClippedText language="json" text={props.contents.text} />
      </section>
    );
  }

  return (
    <section aria-label={props.title} className={section}>
      <p className={title}>{props.title}</p>
      {props.contents.kind === 'sentence' ? (
        <p>{props.contents.text}</p>
      ) : (
        props.contents.parts.map((part) =>
          part.label === props.scriptField ? (
            <ScriptText key={part.label} text={part.text} />
          ) : (
            <div key={part.label ?? ''} className={field}>
              {part.label === null ? null : <code className={fieldLabel}>{part.label}</code>}
              {part.text === '' ? <p className={muted}>empty</p> : <ClippedText text={part.text} />}
            </div>
          ),
        )
      )}
    </section>
  );
}
