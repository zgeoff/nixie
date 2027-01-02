import type { OutputOf } from '@heynixie/contract';
import {
  Badge,
  CodeBlock,
  Disclosure,
  Inline,
  List,
  Loading,
  Notice,
  Pressable,
  Row,
  Section,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { describeDraftRefusal } from './describe-draft-refusal.ts';
import { formatPartName } from './format-part-name.ts';
import type { DraftPreviewOptions } from './use-draft-preview.ts';
import { useDraftPreview } from './use-draft-preview.ts';

interface PromptPreviewProps extends DraftPreviewOptions {
  readonly agentName: string;
  readonly threadName: string | undefined;

  // How often you asked for the preview. Each time it takes the focus and your latest words.
  readonly previewRequest: number;
  readonly onBack: () => void;
}

// The whole prompt of one agent, with what you are writing in place of the saved words.
export function PromptPreview(props: PromptPreviewProps): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (props.previewRequest > 0) {
      heading.current?.focus();
    }
  }, [props.previewRequest]);

  return (
    <Section
      actions={
        props.edit === null ? null : (
          <Pressable kind="plain" label="Back to edit" onClick={props.onBack} size="small" />
        )
      }
      detail={`${props.agentName} · ${props.threadName ?? 'No thread'}`}
      ref={heading}
      tabIndex={-1}
      title="Prompt preview"
    >
      <PreviewContent
        agentID={props.agentID}
        edit={props.edit}
        key={JSON.stringify([props.agentID, props.threadID, props.previewRequest])}
        threadID={props.threadID}
      />
    </Section>
  );
}

function PreviewContent(props: DraftPreviewOptions): ReactNode {
  const preview = useDraftPreview(props);
  const read = preview.read;
  const shown = preview.shown;
  const refusal = read.isError ? describeDraftRefusal(read.error) : null;

  return (
    <>
      {props.edit === null && !preview.isBehind ? null : (
        <Inline>
          {shown === null ? null : (
            <span>
              {shown.edit === null
                ? 'Previewing saved text'
                : `Previewing unsaved text of ${shown.edit.label}`}
            </span>
          )}
          {preview.isBehind ? <Badge tone="yellow">Before your latest changes</Badge> : null}
          {props.edit === null || (shown?.edit === null && !preview.isComparing) ? null : (
            <Pressable
              kind="plain"
              label={preview.isComparing ? 'Show draft' : 'Show saved prompt'}
              onClick={preview.toggleCompare}
              size="small"
            />
          )}
        </Inline>
      )}
      {read.isFetching ? (
        <Loading>{shown === null ? 'Rendering the prompt…' : 'Updating the preview…'}</Loading>
      ) : null}
      {refusal === null ? (
        <ReadProblem read={read}>
          {shown === null ? 'The preview did not load.' : 'The preview did not update.'}
        </ReadProblem>
      ) : (
        <div role="alert">
          <Notice tone="yellow">{refusal}</Notice>
        </div>
      )}
      {shown === null ? null : <RenderedPrompt prompt={shown.prompt} />}
    </>
  );
}

type Rendered = OutputOf<'instructions.render'>;

interface RenderedPromptProps {
  readonly prompt: Rendered;
}

type Part = Rendered['parts'][number];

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

function RenderedPrompt(props: RenderedPromptProps): ReactNode {
  const prompt = props.prompt;

  return (
    <>
      {prompt.warnings.map((warning) => (
        <Notice key={warning} tone="plain">
          {warning}
        </Notice>
      ))}
      <CodeBlock label="Full system prompt">{prompt.system}</CodeBlock>
      <Disclosure label="Prompt sources">
        <List aria-label="Prompt sources" density="compact">
          {prompt.parts.map((part, position) => {
            const name = formatPartName(part.id.slice(part.id.indexOf('.') + 1));

            return (
              <Row
                facts={`${sourceNames[part.source]} · ${scopeNames[part.affects]}${part.editable ? '' : ' · Read only'}`}
                key={`${part.id}:${position}`}
                title={name}
              >
                {part.leftOut ?? <CodeBlock label={`Text of ${name}`}>{part.text}</CodeBlock>}
              </Row>
            );
          })}
        </List>
      </Disclosure>
      <Disclosure label={`Available tools (${prompt.tools.length})`}>
        <List aria-label="Available tools" density="compact">
          {prompt.tools.map((tool) => (
            <Row facts={tool.description} key={tool.name} title={<code>{tool.name}</code>} />
          ))}
        </List>
      </Disclosure>
    </>
  );
}
