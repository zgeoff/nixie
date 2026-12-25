import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { collectTextChanges } from './collect-text-changes.ts';
import { textBox } from './text-box.ts';

export interface TextDifferenceProps {
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

const removed = css({ color: 'textMuted', textDecoration: 'line-through' });
const added = css({ fontWeight: 'bold', textDecoration: 'underline' });

// One text with the words that went struck through and the words that came underlined.
export function TextDifference(props: TextDifferenceProps): ReactNode {
  const changes = collectTextChanges(props.before, props.after);

  return (
    <pre aria-label={props.label} className={textBox}>
      {changes.map((change, index) => {
        const key = `${String(index)} ${change.kind}`;

        return match(change.kind)
          .with('same', () => <span key={key}>{change.text}</span>)
          .with('removed', () => (
            <del className={removed} key={key}>
              {change.text}
            </del>
          ))
          .with('added', () => (
            <ins className={added} key={key}>
              {change.text}
            </ins>
          ))
          .exhaustive();
      })}
    </pre>
  );
}
