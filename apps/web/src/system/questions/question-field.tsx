import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Thumbnail } from '../files/thumbnail.tsx';
import { buildHTMLFrameDocument } from './build-html-frame-document.ts';
import { formatFileLine } from './format-file-line.ts';
import type { QuestionField as Field, FileField } from './types.ts';

export interface QuestionFieldProps {
  readonly field: Field;

  // the words being written in place of the field's own, or null while it isn't edited
  readonly draft: string | null;

  // whether the answer went or the question closed, so nixie would take no more words
  readonly isReadOnly: boolean;
  readonly onDraft: (value: string) => void;
}

const frame = css({
  backgroundColor: 'white',
  borderRadius: 'md',
  borderWidth: '1px',
  height: '20rem',
  width: '100%',
});

const editor = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  minHeight: '16',
  padding: '2',
  width: 'full',
});

const closed = css({ color: 'textMuted' });

// One line of a card. A private one says only that it is private until you open it. HTML shows in a frame that runs nothing, loads nothing and has no origin, and
// a field that has only a form shows the form.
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
    .with({ file: P.nonNullable }, (field) => <FileFieldLine field={field} />)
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
          readOnly={props.isReadOnly}
          value={props.draft}
        />
      ),
    )
    .with({ edit: P.nonNullable }, (field) => (
      <textarea
        aria-label={field.label}
        className={editor}
        onChange={(event) => {
          props.onDraft(event.target.value);
        }}
        readOnly={props.isReadOnly}
        value={props.draft ?? ''}
      />
    ))
    .with({ isPrivate: true }, () => <span className={closed}>Private</span>)
    .exhaustive();
}

interface FileFieldLineProps {
  readonly field: FileField;
}

// A picture shows small above its name, because you answer for what is in it.
function FileFieldLine(props: FileFieldLineProps): ReactNode {
  const facts = props.field.facts;
  const line = formatFileLine(props.field);

  if (facts === undefined || !facts.type.startsWith('image/')) {
    return line;
  }

  return (
    <>
      <Thumbnail alt={facts.name} fileID={props.field.file.id} />
      {line}
    </>
  );
}
