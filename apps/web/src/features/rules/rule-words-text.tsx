import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../../system/design/disclosure/disclosure.tsx';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import { RulePatterns } from './rule-patterns.tsx';
import type { RuleWords } from './types.ts';
import { useRuleNames } from './use-rule-names.ts';

export interface RuleWordsTextProps {
  readonly words: RuleWords;
  readonly effects?: readonly string[] | undefined;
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
  const effects = props.effects ?? [];
  const sentence = describeActions(props.words.words, effects);

  return (
    <div>
      <p>
        <RuleSentence names={names} sentence={sentence ?? props.words.words} />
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
      {sentence === null ? null : <RulePatterns effects={effects} />}
    </div>
  );
}

// Only shorten the complete leading list. Exceptions can mention the very same effects.
function describeActions(sentence: string, effects: readonly string[]): string | null {
  if (effects.length < 2) {
    return null;
  }

  const lead = /^(?:\*\*(?:Allow|Deny)\*\*|\*\*Ask\*\* before|Allow|Deny|Ask before) /u.exec(
    sentence,
  )?.[0];

  if (lead === undefined) {
    return null;
  }

  const parts = lead.startsWith('**') ? effects.map((effect) => `\`${effect}\``) : effects;
  const prefix = `${lead}${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}`;
  const rest = sentence.slice(prefix.length);

  if (!sentence.startsWith(prefix) || !/^(?: when |, |\.(?: |$))/u.test(rest)) {
    return null;
  }

  return `${lead}the effects listed below${rest}`;
}
