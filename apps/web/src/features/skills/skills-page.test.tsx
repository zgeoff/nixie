import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SkillsPage } from './skills-page.tsx';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';

test('it lists each skill with whose it is, and the retired ones only when you ask', async () => {
  const stub = buildStubNixie({
    'skills.list': {
      skills: [
        buildMockListedSkill({ skillID: 'skill-1', layer: 'assistant' }),
        buildMockListedSkill({ skillID: 'skill-2', state: 'stood-in-for' }),
        buildMockListedSkill({ skillID: 'skill-3', name: 'tides', state: 'retired' }),
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  await rendered.findAllByRole('link', { name: 'kites' });

  const before = rendered.queryByRole('link', { name: 'tides' });

  await user.click(rendered.getByRole('checkbox', { name: 'Show retired skills' }));

  const places = rendered.getAllByText(/version 9c1f02ab41d0/u).map((place) => place.textContent);

  expect({ before, places }).toStrictEqual({
    before: null,
    places: [
      "The assistant's · version 9c1f02ab41d0",
      "Yours · The assistant's skill of this name stands in for it · version 9c1f02ab41d0",
      'Yours · Retired · version 9c1f02ab41d0',
    ],
  });
});

test('it turns a skill off with its switch', async () => {
  const stub = buildStubNixie({
    'skills.list': { skills: [buildMockListedSkill()] },
    'skills.switch': { isOn: false },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const control = await rendered.findByRole('switch', { name: 'Use kites' });

  await user.click(control);

  expect(stub.calls).toContainEqual({
    operation: 'skills.switch',
    input: { name: 'kites', isOn: false },
    clientActionID: expect.any(String),
  });
});
