import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ResetControl } from './reset-control.tsx';
import { textBox } from './text-box.ts';
import { TextDifference } from './text-difference.tsx';
import { TextEditor } from './text-editor.tsx';
import type { OnPromptPreview, ShownText, TextDraft } from './types.ts';

export interface TextSectionProps {
  readonly prompt: string;
  readonly agentID?: string | undefined;
  readonly onPreview?: OnPromptPreview | undefined;

  // What names the text among every other one of the page, such as safety in Tasks.
  readonly name: string;
  readonly text: ShownText;
  readonly version: number | null;

  // false in a prompt that this nixie lacks, which only a reset of the whole prompt clears
  readonly canReset: boolean;

  // null while the editor is closed
  readonly draft: TextDraft | null;
  readonly onDraft: (draft: TextDraft | null) => void;
  readonly onSaved: (version: number) => void;
}

const summary = css({ cursor: 'pointer', fontSize: 'sm' });

// One text as it is in force, with an editor. For one of yours, it marks what differs from the
// built-in text and offers a reset.
export function TextSection(props: TextSectionProps): ReactNode {
  const text = props.text;
  const shown = text.yours ?? text.builtIn ?? '';
  const isGone = text.part !== null && text.builtIn === null;

  return (
    <section aria-label={props.name} className={pageStyles.stack}>
      {text.part === null ? null : (
        <>
          <h3 className={pageStyles.subheading}>{text.label}</h3>
          <p className={pageStyles.muted}>{describeSource(text)}</p>
        </>
      )}
      {shown === '' ? (
        <p className={pageStyles.muted}>Empty.</p>
      ) : (
        <pre className={textBox}>{shown}</pre>
      )}
      {text.yours === null || text.builtIn === null ? null : (
        <details>
          <summary className={summary}>What differs from the built-in text</summary>
          <TextDifference
            after={text.yours}
            before={text.builtIn}
            label={`What you changed in ${props.name}`}
          />
        </details>
      )}
      {props.draft === null ? (
        <div className={pageStyles.actions}>
          {isGone ? null : (
            <Pressable
              size="medium"
              kind="plain"
              label="Edit"
              aria-label={`Edit ${props.name}`}
              onClick={() => {
                props.onDraft({
                  text: shown,
                  start: shown,
                  base: props.version,
                  yours: text.yours,
                });
              }}
              type="button"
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
        </div>
      ) : (
        <TextEditor
          agentID={props.agentID}
          onPreview={props.onPreview}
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
          prompt={props.prompt}
          values={text.values}
        />
      )}
    </section>
  );
}

function describeSource(text: ShownText): string {
  if (text.builtIn === null) {
    return 'Yours, for a part that this nixie no longer has';
  }

  return text.yours === null ? 'Built in' : 'Yours';
}
