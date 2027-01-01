import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import type { RuleWords } from './types.ts';
import { useRuleNames } from './use-rule-names.ts';

export interface RuleWordsTextProps {
  readonly words: RuleWords;
}

const expression = css({
  fontFamily: 'mono',
  fontSize: 'sm',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  padding: '14px',
  borderRadius: 'panelField',
  backgroundColor: 'bg.slip',
  marginTop: '6px',
});

// A rule in words. A condition shows its note first, then what it says, then itself behind a control.
export function RuleWordsText(props: RuleWordsTextProps): ReactNode {
  const names = useRuleNames(props.words.words);
  const condition = props.words.condition;

  return (
    <div>
      <p>
        <RuleSentence names={names} sentence={props.words.words} />
      </p>
      {condition === undefined ? null : (
        <>
          <p>
            <strong>{condition.noteBy === 'you' ? 'Your note' : "nixie's note"}:</strong>{' '}
            {condition.note}
          </p>
          <p>
            Only when <RuleSentence sentence={condition.words} />
          </p>
          <Disclosure label="Show the expression">
            <pre className={expression}>{condition.cel}</pre>
          </Disclosure>
        </>
      )}
    </div>
  );
}
