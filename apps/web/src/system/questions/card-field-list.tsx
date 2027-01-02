import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { QuestionField } from './types.ts';

export interface CardFieldListProps<Field extends Pick<QuestionField, 'label'>> {
  readonly fields: readonly Field[];
  readonly renderField: (field: Field) => ReactNode;

  // a line to leave out for now, while the others keep their places and what you type in them
  readonly isHidden?: (field: Field) => boolean;
}

const fieldList = css({
  backgroundColor: 'bg.raised',
  borderRadius: 'panelField',
  minWidth: '0',
  textStyle: 'listWords',
  paddingInline: '3',
  '& > div': {
    display: 'grid',
    minWidth: '0',
    paddingBlock: '2.5',
    gridTemplateColumns: { base: 'minmax(0, 1fr)', md: 'clamp(6rem, 26%, 9rem) minmax(0, 1fr)' },
    gap: { base: '1', md: '3' },
    '& + div': { borderTopWidth: '1px', borderColor: 'border.hairline' },
  },
  '& dt': { color: 'text.muted', textStyle: 'noteStrong' },
  '& dd': { minWidth: '0', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

// The lines of a card, each with its label.
export function CardFieldList<Field extends Pick<QuestionField, 'label'>>(
  props: CardFieldListProps<Field>,
): ReactNode {
  return props.fields.length === 0 ? null : (
    <dl aria-label="Request fields" className={fieldList}>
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
