import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SkillsPage } from './skills-page.tsx';
import { buildMockListedSkill } from './test-utils/build-mock-listed-skill.ts';

test('it lists included skills and shows retired skills when you ask', async () => {
  const stub = buildStubNixie({
    'skills.list': {
      skills: [
        buildMockListedSkill({ skillID: 'skill-1' }),
        buildMockListedSkill({ skillID: null, name: 'screens:widgets' }),
        buildMockListedSkill({ skillID: 'skill-3', name: 'tides', state: 'retired' }),
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  await rendered.findAllByRole('link', { name: 'kites' });

  const before = rendered.queryByRole('link', { name: 'tides' });

  await user.click(rendered.getByRole('checkbox', { name: 'Show retired skills' }));

  const places = rendered.getAllByText(/Version 9c1f02ab41d0/u).map((place) => place.textContent);

  expect({ before, places }).toStrictEqual({
    before: null,
    places: [
      'Version 9c1f02ab41d0',
      'Comes with nixie · Version 9c1f02ab41d0',
      'Retired · Version 9c1f02ab41d0',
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

test('it keeps the skill you were typing when it can no longer read the skills', async () => {
  const stub = buildStubNixie({ 'skills.list': { skills: [] } });
  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a skill' });

  await user.click(add);

  const name = rendered.getByLabelText('Name');

  await user.type(name, 'tides');

  stub.updateResult('skills.list', { kind: 'unreachable', operation: 'skills.list' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The skills did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('tides')).toBeInTheDocument();
});

test('it filters the skill list by description without clearing a draft or revealing retired skills', async () => {
  const stub = buildStubNixie({
    'skills.list': {
      skills: [
        buildMockListedSkill(),
        buildMockListedSkill({
          skillID: 'skill-2',
          name: 'tides',
          description: 'Checks the coast.',
        }),
        buildMockListedSkill({
          skillID: 'skill-3',
          name: 'surf',
          description: 'Along the coast.',
          state: 'retired',
        }),
      ],
    },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a skill' });

  await user.click(add);

  const name = rendered.getByLabelText('Name');

  await user.type(name, 'baskets');
  await user.keyboard('{Escape}');
  await user.type(rendered.getByRole('searchbox', { name: 'Find a skill' }), 'Coast');

  expect(rendered.getByRole('link', { name: 'tides' })).toBeInTheDocument();
  expect(rendered.queryByRole('link', { name: 'surf' })).toBeNull();
  expect(rendered.queryByRole('link', { name: 'kites' })).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Clear the search' }));

  expect(rendered.getByRole('link', { name: 'kites' })).toBeInTheDocument();

  await user.click(add);

  expect(rendered.getByLabelText('Name')).toHaveValue('baskets');
});

test('it keeps a pending switch and reports a failed change across searches', async () => {
  const stub = buildStubNixie({ 'skills.list': { skills: [buildMockListedSkill()] } });
  const gate = stub.hold('skills.switch');

  stub.updateResult('skills.switch', { kind: 'unreachable', operation: 'skills.switch' });

  const user = userEvent.setup();
  const page = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const toggle = await page.findByRole('switch', { name: 'Use kites' });

  await user.click(toggle);
  await user.type(page.getByRole('searchbox', { name: 'Find a skill' }), 'garden');
  await user.click(page.getByRole('button', { name: 'Clear the search' }));

  expect(page.getByRole('switch', { name: 'Use kites' })).toBeDisabled();

  gate.resolve();

  const alert = await page.findByRole('alert');

  expect(alert).toHaveTextContent('The switch did not change.');
});

test('it finds skills by an exact tool name as you type', async () => {
  const stub = buildStubNixie({
    'skills.list': { skills: [buildMockListedSkill({ coveredTools: ['weather_read'] })] },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const search = await rendered.findByRole('searchbox', { name: 'Find a skill' });

  await user.type(search, 'WEATHER_READ');

  expect(rendered.getByRole('link', { name: 'kites' })).toBeVisible();
});

test('it keeps the draft when you hide and reopen the form', async () => {
  const stub = buildStubNixie({ 'skills.list': { skills: [] } });
  const user = userEvent.setup();
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a skill' });

  await user.click(add);
  await user.type(rendered.getByLabelText('Name'), 'lanterns');

  expect(rendered.getByRole('dialog', { name: 'Add a skill' })).toBeVisible();
  expect(rendered.queryByLabelText('Take it from a folder')).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Import folder' }));

  expect(rendered.getByRole('button', { name: 'Choose folder' })).toBeVisible();
  expect(rendered.queryByRole('textbox', { name: 'Text of SKILL.md' })).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Write a skill' }));

  expect(rendered.getByLabelText('Name')).toHaveValue('lanterns');

  await user.click(rendered.getByRole('button', { name: 'Close' }));

  expect(add).toHaveFocus();
  expect(rendered.queryByRole('dialog')).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Add a skill' }));

  expect(rendered.getByLabelText('Name')).toHaveValue('lanterns');
  expect(rendered.getByLabelText('Name')).toHaveFocus();
});

test('it keeps Add a skill in the header while checking for existing skills', async () => {
  const stub = buildStubNixie({ 'skills.list': { skills: [] } });
  const gate = stub.hold('skills.list');
  const rendered = renderWithRouter(<SkillsPage />, { nixie: stub.nixie });

  const add = await rendered.findByRole('button', { name: 'Add a skill' });

  expect(add).toBeDisabled();
  expect(rendered.queryByRole('dialog')).toBeNull();

  gate.resolve();

  await rendered.findByText(/No active skills/u);

  expect(add).toBeEnabled();
});
