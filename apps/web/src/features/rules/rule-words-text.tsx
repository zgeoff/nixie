import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { useActors } from '../../system/actors/use-actors.ts';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import type { RuleWords } from './types.ts';

export interface RuleWordsTextProps {
  readonly words: RuleWords;
}

const expression = css({ fontFamily: 'mono', fontSize: 'xs', whiteSpace: 'pre-wrap' });

// A rule in words. A condition shows its note first, then what it says, then itself behind a control.
export function RuleWordsText(props: RuleWordsTextProps): ReactNode {
  const actors = useActors();
  const condition = props.words.condition;

  return (
    <div>
      <p>
        <RuleSentence names={actors.labels} sentence={props.words.words} />
      </p>
      {condition === undefined ? null : (
        <>
          <p>
            <strong>Note:</strong> {condition.note}
          </p>
          <p>
            Only when <RuleSentence sentence={condition.words} />
          </p>
          <details>
            <summary>Show the expression</summary>
            <pre className={expression}>{condition.cel}</pre>
          </details>
        </>
      )}
    </div>
  );
}
