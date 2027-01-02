import { CodeBlock, Disclosure, Empty, Inline, Pressable, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { WordDiff } from '../../system/text/word-diff.tsx';
import { ResetControl } from './reset-control.tsx';
import { SavedNote } from './saved-note.tsx';
import { TextEditor } from './text-editor.tsx';
import type { PreviewJoin, ShownText, TextDraft } from './types.ts';

export interface TextSectionProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly preview?: PreviewJoin | undefined;

  // What names the text among every other one of the page, such as safety in Conversation.
  readonly name: string;
  readonly text: ShownText;
  readonly version: number | null;

  // the version that your last change here made, or null before any
  readonly saved: number | null;

  // false in a prompt that this nixie lacks, which only a reset of the whole prompt clears
  readonly canReset: boolean;

  // null while the editor is closed
  readonly draft: TextDraft | null;
  readonly onDraft: (draft: TextDraft | null) => void;
  readonly onSaved: (version: number) => void;
}

// One text as it is in force, with an editor. For one of yours, it marks what differs from the
// built-in text and offers a reset.
export function TextSection(props: TextSectionProps): ReactNode {
  const text = props.text;
  const shown = text.yours ?? text.builtIn ?? '';
  const words = <CodeBlock label={`Text of ${props.name}`}>{shown}</CodeBlock>;

  const body =
    text.yours === null && shown.length > 600 ? (
      <Disclosure label="Read built-in text">{words}</Disclosure>
    ) : (
      words
    );

  const isGone = text.part !== null && text.builtIn === null;

  return (
    <Stack>
      {shown === '' ? <Empty>Empty.</Empty> : body}
      {text.yours === null || text.builtIn === null ? null : (
        <Disclosure label="What differs from the built-in text">
          <CodeBlock label={`What you changed in ${props.name}`}>
            <WordDiff after={text.yours} before={text.builtIn} />
          </CodeBlock>
        </Disclosure>
      )}
      <SavedNote version={props.saved} />
      {props.draft === null ? (
        <Inline>
          {isGone ? null : (
            <Pressable
              aria-label={`Edit ${props.name}`}
              kind="plain"
              label="Edit"
              onClick={() => {
                props.onDraft({
                  text: shown,
                  start: shown,
                  base: props.version,
                  yours: text.yours,
                });
              }}
              size="small"
            />
          )}
          {!props.canReset || text.yours === null ? null : (
            <ResetControl
              agentID={props.agentID}
              label={props.name}
              onDone={props.onSaved}
              part={text.part ?? undefined}
              prompt={props.prompt}
              version={props.version}
            />
          )}
        </Inline>
      ) : (
        <TextEditor
          agentID={props.agentID}
          draft={props.draft}
          label={props.name}
          onChange={props.onDraft}
          onClosed={() => {
            props.onDraft(null);
          }}
          onSaved={(version) => {
            props.onDraft(null);
            props.onSaved(version);
          }}
          part={text.part}
          preview={props.preview}
          prompt={props.prompt}
          values={text.values}
        />
      )}
    </Stack>
  );
}
