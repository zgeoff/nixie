import { CodeBlock, Disclosure, Stack } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { RuleNameFields } from '../../system/questions/collect-rule-subjects.ts';
import type { OfferedRule } from '../../system/questions/find-rule-offer.ts';
import { RuleSentence } from '../../system/questions/rule-sentence.tsx';
import { useRuleNames } from '../../system/questions/use-rule-names.ts';
import { dropRuleEnd } from './drop-rule-end.ts';
import { RulePatterns } from './rule-patterns.tsx';
import type { RuleWords } from './types.ts';

export interface RuleWordsTextProps {
  readonly words: RuleWords;

  // the rule itself, when the page has it, which says what its IDs stand for
  readonly rule?: (RuleNameFields & Pick<OfferedRule, 'effects'>) | null | undefined;
}

// A rule in words, without its end, which each page shows beside them. A condition shows its note first, then what it says, then itself behind a control.
export function RuleWordsText(props: RuleWordsTextProps): ReactNode {
  const whole = dropRuleEnd(props.words.words);
  const names = useRuleNames(whole, props.rule ?? {});
  const condition = props.words.condition;
  const effects = props.rule?.effects ?? [];
  const sentence = describeActions(whole, effects);

  return (
    <Stack gap="tight">
      <p>
        <RuleSentence names={names} sentence={sentence ?? whole} />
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
            <CodeBlock label="Expression">{condition.cel}</CodeBlock>
          </Disclosure>
        </>
      )}
      {sentence === null ? null : <RulePatterns effects={effects} />}
    </Stack>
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
