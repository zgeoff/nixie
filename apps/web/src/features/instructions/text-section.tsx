import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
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

// One text as it is in force, with an editor. For one of yours, it marks what differs from the
// built-in text and offers a reset.
export function TextSection(props: TextSectionProps): ReactNode {
  const text = props.text;
  const shown = text.yours ?? text.builtIn ?? '';
  const words = <pre className={textBox}>{shown}</pre>;

  const body =
    text.yours === null && shown.length > 600 ? (
      <Disclosure label="Read built-in text">{words}</Disclosure>
    ) : (
      words
    );

  const isGone = text.part !== null && text.builtIn === null;

  return (
    <section aria-label={props.name} className={pageStyles.stack}>
      {text.part === null ? null : (
        <div className={pageStyles.rowHeader}>
          <h3 className={css({ textStyle: 'menuGroup' })}>{text.label}</h3>
          <p className={pageStyles.muted}>{describeSource(text)}</p>
        </div>
      )}
      {shown === '' ? <p className={pageStyles.muted}>Empty.</p> : body}
      {text.yours === null || text.builtIn === null ? null : (
        <Disclosure label="What differs from the built-in text">
          <TextDifference
            after={text.yours}
            before={text.builtIn}
            label={`What you changed in ${props.name}`}
          />
        </Disclosure>
      )}
      {props.draft === null ? (
        <div className={pageStyles.actions}>
          {isGone ? null : (
            <Pressable
              size="small"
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
