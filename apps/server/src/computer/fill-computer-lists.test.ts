import { expect, onTestFinished, test } from 'bun:test';
import { buildAlwaysAllowRule, toolShapes } from '@heynixie/policy/rules';
import { fillComputerLists } from './fill-computer-lists';

function setupTest() {
  // the policy's test preload installs the computer's shapes before each test, so a server that has
  // filled nothing starts with none
  toolShapes.set([]);

  onTestFinished(() => {
    toolShapes.set([]);
  });

  return {
    runFacts: {
      shortID: 'ab12',
      tool: 'computer.run',
      input: { command: 'ls -la' },
      destinations: [],
      content: [],
    },
  };
}

test('it gives the command tool an always-allow rule that pins the command when the computer is on', () => {
  const ctx = setupTest();

  fillComputerLists({ computer: {} });

  expect(buildAlwaysAllowRule(ctx.runFacts)?.form.checks).toStrictEqual([
    { arg: 'command', op: 'matches', value: expect.any(String) },
  ]);
});

test.each(['computer.browser_click', 'computer.browser_fill'])(
  'it offers no standing rule for %s when the computer is on',
  (tool) => {
    const ctx = setupTest();

    fillComputerLists({ computer: {} });

    const rule = buildAlwaysAllowRule({
      ...ctx.runFacts,
      tool,
      input: { tab: 't3', element: 'E8' },
      destinations: ['studio.test'],
      content: [],
    });

    expect(rule).toBeNull();
  },
);

test('it keeps only the temporary targets for earlier proposals when the computer is off', () => {
  setupTest();
  fillComputerLists({ computer: {} });
  fillComputerLists({});

  expect(toolShapes.list()).toStrictEqual([
    { kind: 'temporary', tools: ['computer.browser_click', 'computer.browser_fill'] },
  ]);
});
