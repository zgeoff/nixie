import { expect, test } from 'bun:test';
import { renderRestart } from './render-restart.ts';

function setupTest() {
  return {
    restart: {
      version: '2.1.0',
      previousVersion: '2.0.0',
      previousTools: ['garden_dig', 'garden_water'],
      tools: ['garden_dig', 'garden_water'],
      isPersonaUpdated: false,
    },
  };
}

test('it names both versions of a restart that changed nothing for the model', () => {
  const ctx = setupTest();

  expect(renderRestart(ctx.restart)).toBe('nixie restarted on version 2.1.0 (was 2.0.0).');
});

test('it names the new tools, the removed ones and the persona, in that order', () => {
  const ctx = setupTest();

  expect(
    renderRestart({
      ...ctx.restart,
      tools: ['garden_water', 'garden_sow', 'garden_plan'],
      isPersonaUpdated: true,
    }),
  ).toBe(
    'nixie restarted on version 2.1.0 (was 2.0.0).\n  Changed for you: new tools: garden_plan, garden_sow; removed tools: garden_dig; persona updated.',
  );
});
