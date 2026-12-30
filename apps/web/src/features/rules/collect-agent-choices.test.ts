import { expect, test } from 'bun:test';
import { collectAgentChoices } from './collect-agent-choices.ts';

test('it offers each active agent by the ID a rule names it with', () => {
  const agents = [
    { agentID: 'a-1', shortID: 'agn_4t9q', name: 'Aster', state: 'active', isOriginal: true },
    { agentID: 'a-2', shortID: 'agn_7h2m', name: 'Tern', state: 'retired', isOriginal: false },
  ];

  expect(collectAgentChoices(agents)).toStrictEqual([
    { id: 'agn_4t9q', agentID: 'a-1', name: 'Aster' },
  ]);
});
