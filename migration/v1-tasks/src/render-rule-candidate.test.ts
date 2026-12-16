import { expect, test } from 'bun:test';
import { renderRuleCandidate } from './render-rule-candidate';

test('it writes each rule with its notes, each line to check and the rules left out, as comments', () => {
  expect(
    renderRuleCandidate(
      [
        {
          id: 'clock',
          body: { outcome: 'allow', tools: ['time.now'], contexts: ['task'] },
          notes: [
            'approved by the owner in v1 on 2026-12-01, in the change c-1: Approved\nfor a job',
          ],
          attention: ['check the clock'],
        },
      ],
      [{ id: 'tasks-list', reason: 'a v2 task never calls tasks.list' }],
    ),
  ).toBe(
    [
      '# Rules carried from v1 by nixie-v1-import. This file is a candidate: nixie puts none of these',
      '# rules in force. nixie reads rules only from the folder NIXIE_RULES_DIR names. Read each rule,',
      '# and each line marked "check:", then copy the rules you want into a file in that folder.',
      '# Until then, a call these rules allowed in v1 waits for your approval, unless another rule in',
      '# that folder allows it.',
      '',
      '# clock: approved by the owner in v1 on 2026-12-01, in the change c-1: Approved for a job',
      '# check: check the clock',
      'clock:',
      '  outcome: allow',
      '  tools:',
      '    - time.now',
      '  contexts:',
      '    - task',
      '',
      '# Left out, because v2 would read them as allowing other calls, or as matching none:',
      '#   tasks-list: a v2 task never calls tasks.list',
      '',
    ].join('\n'),
  );
});
