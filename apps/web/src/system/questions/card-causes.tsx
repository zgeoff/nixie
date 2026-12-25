import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';

export interface CardCausesProps {
  // each step by its name, from where it began
  readonly causes: readonly string[];
}

const details = css({ color: 'textMuted', fontSize: 'sm', '& > summary': { cursor: 'pointer' } });
const steps = css({ listStyleType: 'decimal', paddingInlineStart: '6' });

// Each step from your message to what asked, folded, so a long chain never moves the buttons.
export function CardCauses(props: CardCausesProps): ReactNode {
  return props.causes.length === 0 ? null : (
    <details className={details}>
      <summary>How this came about</summary>
      <ol aria-label="How this came about" className={steps}>
        {props.causes.map((cause, index) => (
          <li key={index}>{cause}</li>
        ))}
      </ol>
    </details>
  );
}
