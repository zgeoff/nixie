import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import type { QuestionField } from './types.ts';

export interface CardFieldListProps<Field extends Pick<QuestionField, 'label'>> {
  readonly fields: readonly Field[];
  readonly renderField: (field: Field) => ReactNode;

  // a line to leave out for now, while the others keep their places and what you type in them
  readonly isHidden?: (field: Field) => boolean;
}

const fieldList = css({
  backgroundColor: 'surface',
  borderRadius: 'md',
  display: 'grid',
  fontSize: 'sm',
  gap: '2',
  padding: '3',
  '& > div': {
    display: 'grid',
    gridTemplateColumns: 'clamp(6rem, 28%, 8rem) minmax(0, 1fr)',
    gap: '2',
  },
  '& dt': { color: 'textMuted', fontWeight: 'medium' },
  '& dd': { gridColumn: '2', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

// The lines of a card, each with its label.
export function CardFieldList<Field extends Pick<QuestionField, 'label'>>(
  props: CardFieldListProps<Field>,
): ReactNode {
  return props.fields.length === 0 ? null : (
    <dl className={fieldList}>
      {props.fields.map((field, index) =>
        props.isHidden?.(field) === true ? null : (
          <div key={index}>
            <dt>{field.label}</dt>
            <dd>{props.renderField(field)}</dd>
          </div>
        ),
      )}
    </dl>
  );
}
