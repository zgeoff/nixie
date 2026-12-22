import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { writtenSkillRows } from '../test-utils/mocks/written-skill-rows';
import { render } from '../test-utils/render';
import { SkillNotice } from './skill-notice';

test('it names a new skill, its version and the rule that applied it', () => {
  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        isNew: true,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  expect(rendered.getByRole('note')).toHaveTextContent(
    'nixie saved the new skill kite-forecast, version a1b2c3d4e5f6, under your rule allow-skill-writes. · View',
  );
});

test('it names a new version of a skill in force', () => {
  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
        isNew: false,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  expect(rendered.getByRole('note')).toHaveTextContent(
    'nixie saved a new version of the skill kite-forecast, version 0f1e2d3c4b5a, under your rule allow-skill-writes. · View',
  );
});

test('it shows the words each file changed when the view opens', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await writtenSkillRows.create({
    approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
    name: 'kite-forecast',
    files: [{ path: 'SKILL.md', before: 'Check the wind.\n', after: 'Check the gusts.\n' }],
  });

  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
        isNew: false,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  await user.click(rendered.getByRole('button', { name: 'View' }));

  const file = await rendered.findByRole('listitem', { name: 'SKILL.md' });

  const removed = file.querySelector('del')?.textContent;
  const added = file.querySelector('ins')?.textContent;

  expect({ removed, added }).toStrictEqual({ removed: 'wind.', added: 'gusts.' });
});

test('it undoes the skill and says so', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await writtenSkillRows.create({
    approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
    name: 'kite-forecast',
    files: [{ path: 'SKILL.md', before: 'Check the wind.\n', after: 'Check the gusts.\n' }],
  });

  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
        isNew: false,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  await user.click(rendered.getByRole('button', { name: 'View' }));

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  await user.click(undo);

  await waitFor(() => {
    expect(rendered.getByRole('status')).toHaveTextContent('Undone.');
  });

  const written = writtenSkillRows.findFirst((query) =>
    query.where({ approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a' }),
  );

  expect(written?.isInForce).toBe(false);
});

test('it says a new skill the repo lacks goes away on undo', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await writtenSkillRows.create({
    approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
    name: 'kite-forecast',
    isInRepo: false,
    files: [{ path: 'SKILL.md', before: null, after: 'Check the wind.\n' }],
  });

  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
        isNew: true,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  await user.click(rendered.getByRole('button', { name: 'View' }));

  const undo = await rendered.findByRole('button', { name: 'Undo' });

  expect(undo.parentElement).toHaveTextContent('Undo removes the skill. Undo');
});

test('it shows no Undo for a skill no longer in force', async () => {
  const user = userEvent.setup();

  await createDeviceSession();

  await writtenSkillRows.create({
    approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
    name: 'kite-forecast',
    isInForce: false,
    files: [{ path: 'SKILL.md', before: 'Check the wind.\n', after: 'Check the gusts.\n' }],
  });

  const rendered = render(
    <SkillNotice
      notice={{
        approvalID: '2b7e4c1a-9d3f-4e8a-b6c5-0f1e2d3c4b5a',
        name: 'kite-forecast',
        skillHash: '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0',
        isNew: false,
        ruleID: 'allow-skill-writes',
      }}
    />,
  );

  await user.click(rendered.getByRole('button', { name: 'View' }));
  await rendered.findByText('This version is no longer in force.');

  expect(rendered.queryByRole('button', { name: 'Undo' })).toBeNull();
});
