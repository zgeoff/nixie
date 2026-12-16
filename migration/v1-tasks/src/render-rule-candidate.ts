import type { CarriedRule, LeftOutRule } from './collect-rule-plan';

const HEADER = [
  '# Rules carried from v1 by nixie-v1-import. This file is a candidate: nixie puts none of these',
  '# rules in force. nixie reads rules only from the folder NIXIE_RULES_DIR names. Read each rule,',
  '# and each line marked "check:", then copy the rules you want into a file in that folder.',
  '# Until then, a call these rules allowed in v1 waits for your approval, unless another rule in',
  '# that folder allows it.',
];

// A rules file nixie start reads as it is, with what the owner needs to judge each rule in comments.
export function renderRuleCandidate(
  carried: readonly CarriedRule[],
  leftOut: readonly LeftOutRule[],
): string {
  const rules = carried.map((rule) =>
    [
      ...rule.notes.map((note) => `# ${rule.id}: ${toCommentText(note)}`),
      ...rule.attention.map((text) => `# check: ${toCommentText(text)}`),
      Bun.YAML.stringify({ [rule.id]: rule.body }, null, 2).trimEnd(),
    ].join('\n'),
  );

  const left =
    leftOut.length === 0
      ? []
      : [
          [
            '# Left out, because v2 would read them as allowing other calls, or as matching none:',
            ...leftOut.map((rule) => `#   ${rule.id}: ${toCommentText(rule.reason)}`),
          ].join('\n'),
        ];

  return `${[HEADER.join('\n'), ...rules, ...left].join('\n\n')}\n`;
}

// A comment ends at a line break, so text from v1 stays on its line.
function toCommentText(text: string): string {
  return text.replaceAll(/\s+/gu, ' ');
}
