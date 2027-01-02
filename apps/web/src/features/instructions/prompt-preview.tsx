import type { InputOf, OutputOf } from '@heynixie/contract';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SlippedCard } from '../../system/design/slipped-card/slipped-card.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatPartName } from './format-part-name.ts';
import { textBox } from './text-box.ts';

type Part = OutputOf<'instructions.render'>['parts'][number];

const sourceNames: Readonly<Record<Part['source'], string>> = {
  'built-in': 'Built in',
  saved: 'Saved edit',
  draft: 'Unsaved edit',
  profile: 'Agent profile',
  generated: 'Current settings',
  distribution: 'Feature guidance',
};

const scopeNames: Readonly<Record<Part['affects'], string>> = {
  'every-agent': 'Every agent',
  'this-agent': 'This agent',
  'this-thread': 'This thread',
};

interface PromptPreviewProps {
  readonly agentName: string;
  readonly threadName: string | undefined;
  readonly hasEditor: boolean;
  readonly previewRequest: number;
  readonly onBack: () => void;
  readonly input: InputOf<'instructions.render'>;
  readonly onCompare: () => void;
}

export function PromptPreview(props: PromptPreviewProps): ReactNode {
  const nixie = useNixieClient();
  const input = props.input;
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (props.previewRequest > 0) {
      heading.current?.focus();
    }
  }, [props.previewRequest]);

  const rendered = useQuery({
    ...buildOperationQuery(nixie, 'instructions.render', input),
    gcTime: 0,
    retry: false,
  });

  const preview = rendered.isFetching ? undefined : rendered.data;

  return (
    <SlippedCard variant="panel">
      <section
        aria-label="Prompt preview"
        className={css({
          display: 'flex',
          flexDirection: 'column',
          padding: { base: '14px', md: '22px' },
          gap: '16px',
        })}
      >
        <div className={pageStyles.rowHeader}>
          <h2 ref={heading} tabIndex={-1} className={css({ textStyle: 'panelTitle' })}>
            Prompt preview
          </h2>
          {props.hasEditor ? (
            <Pressable kind="sky" size="small" label="Back to edit" onClick={props.onBack} />
          ) : null}
        </div>
        <p className={pageStyles.muted}>
          {props.agentName} · {props.threadName ?? 'No thread'}
        </p>
        {props.hasEditor ? (
          <div className={pageStyles.actions}>
            <span>
              {input.draft === undefined ? 'Previewing saved text' : 'Previewing unsaved text'}
            </span>
            <Pressable
              kind="plain"
              size="medium"
              label={input.draft === undefined ? 'Show draft' : 'Show saved prompt'}
              onClick={props.onCompare}
            />
          </div>
        ) : null}
        {rendered.isFetching ? <p role="status">Rendering the prompt…</p> : null}
        {rendered.isError ? (
          <div role="alert" className={pageStyles.actions}>
            {describeRequestError(rendered.error)}{' '}
            <Pressable
              label="Try again"
              kind="plain"
              size="small"
              onClick={() => {
                void rendered.refetch();
              }}
            />
          </div>
        ) : null}
        {preview === undefined || rendered.isError ? null : (
          <>
            {preview.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
            <pre aria-label="Full system prompt" tabIndex={0} className={textBox}>
              {preview.system}
            </pre>
            <Disclosure label="Prompt sources">
              <ol className={pageStyles.list}>
                {preview.parts.map((part, position) => (
                  <li className={pageStyles.row} key={`${part.id}:${position}`}>
                    <span>{formatPartName(part.id.slice(part.id.indexOf('.') + 1))}</span>
                    <span className={pageStyles.muted}>
                      {sourceNames[part.source]} · {scopeNames[part.affects]}
                      {part.editable ? '' : ' · Read only'}
                    </span>
                    {part.leftOut === null ? (
                      <pre className={textBox}>{part.text}</pre>
                    ) : (
                      <span>{part.leftOut}</span>
                    )}
                  </li>
                ))}
              </ol>
            </Disclosure>
            <Disclosure label={`Available tools (${preview.tools.length})`}>
              <ul className={pageStyles.list}>
                {preview.tools.map((tool) => (
                  <li className={pageStyles.row} key={tool.name}>
                    <code>{tool.name}</code>
                    <span>{tool.description}</span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          </>
        )}
      </section>
    </SlippedCard>
  );
}
