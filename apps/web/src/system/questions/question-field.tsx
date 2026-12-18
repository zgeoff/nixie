import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';
import type { QuestionField as Field } from './types.ts';

export interface QuestionFieldProps {
  readonly field: Field;

  // the words being written in place of the field's own, or null while it isn't edited
  readonly draft: string | null;
  readonly onDraft: (value: string) => void;
}

const frame = css({
  backgroundColor: 'white',
  borderRadius: 'md',
  borderWidth: '1px',
  height: '20rem',
  width: '100%',
});

const editor = css({ borderWidth: '1px', minHeight: '24', padding: '2', width: 'full' });

// One line of a card. HTML shows in a frame that runs nothing, loads nothing and has no origin.
export function QuestionField(props: QuestionFieldProps): ReactNode {
  return match(props.field)
    .with({ html: P.string }, (field) => (
      <iframe
        className={frame}
        referrerPolicy="no-referrer"
        sandbox=""
        srcDoc={buildHTMLFrameDocument(field.html)}
        title={field.label}
      />
    ))
    .with({ file: P.any }, () => 'A stored file, which this page can not open yet')
    .with({ value: P.string }, (field) =>
      props.draft === null ? (
        field.value
      ) : (
        <textarea
          aria-label={field.label}
          className={editor}
          onChange={(event) => {
            props.onDraft(event.target.value);
          }}
          value={props.draft}
        />
      ),
    )
    .exhaustive();
}
