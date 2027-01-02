import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { parseRuleSentence } from './parse-rule-sentence.ts';

export interface RuleSentenceProps {
  readonly sentence: string;

  // the name to show for a value that is the ID of an actor, which says nothing to you
  readonly names?: ReadonlyMap<string, string>;
}

const code = css({ fontFamily: 'mono', fontSize: 'sm' });

export function RuleSentence(props: RuleSentenceProps): ReactNode {
  return parseRuleSentence(props.sentence).map((part, index) => {
    const key = `${String(index)}-${part.kind}`;

    if (part.kind === 'strong') {
      return <strong key={key}>{part.text}</strong>;
    }

    return part.kind === 'code' ? (
      <code className={code} key={key}>
        {props.names?.get(part.text) ?? part.text}
      </code>
    ) : (
      <span key={key}>{part.text}</span>
    );
  });
}
