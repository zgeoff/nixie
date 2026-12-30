import { expect, test } from 'bun:test';
import { buildEmptyRuleDraft } from './build-empty-rule-draft.ts';
import { buildRuleBody } from './build-rule-body.ts';
import { buildRuleDraft } from './build-rule-draft.ts';
import { isDraftAgent, toggleDraftAgent } from './toggle-draft-agent.ts';

test.each(['agn_4t9q', 'a-1'])(
  '#isDraftAgent finds %s in everything else, where a draft made before the list loaded holds it',
  (id) => {
    const draft = buildRuleDraft({ name: 'r', ruling: 'ask', agents: [id] }, 'UTC', null, []);

    expect(isDraftAgent(draft, { id: 'agn_4t9q', agentID: 'a-1', name: 'Aster' })).toBeTrue();
  },
);

test('#toggleDraftAgent takes an unticked agent out of everything else too', () => {
  const draft = buildRuleDraft(
    {
      name: 'r',
      ruling: 'ask',
      agents: ['agn_4t9q', 'agn_7h2m'],
      uses: [{ type: 'skills.skill' }],
    },
    'UTC',
    null,
    [],
  );

  const built = buildRuleBody(
    toggleDraftAgent(draft, { id: 'agn_4t9q', agentID: 'a-1', name: 'Aster' }, false),
    'UTC',
    null,
  );

  expect(built).toStrictEqual({
    kind: 'built',
    body: { name: 'r', ruling: 'ask', agents: ['agn_7h2m'], uses: [{ type: 'skills.skill' }] },
  });
});

test('#toggleDraftAgent adds a ticked agent once', () => {
  const draft = { ...buildEmptyRuleDraft(), rest: '{"agents":["a-1"]}' };
  const toggled = toggleDraftAgent(draft, { id: 'agn_4t9q', agentID: 'a-1', name: 'Aster' }, true);

  expect({ agents: toggled.agents, rest: toggled.rest }).toStrictEqual({
    agents: ['agn_4t9q'],
    rest: '',
  });
});

test('#toggleDraftAgent leaves alone everything else that is not yet JSON', () => {
  const draft = { ...buildEmptyRuleDraft(), rest: '{"agents":' };

  expect(
    toggleDraftAgent(draft, { id: 'agn_4t9q', agentID: 'a-1', name: 'Aster' }, true).rest,
  ).toBe('{"agents":');
});
