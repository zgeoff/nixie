import { expect, test } from 'bun:test';
import { createRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { RuleAdded } from './rule-added.tsx';
import { buildMockListedRule } from './test-utils/build-mock-listed-rule.ts';

function setupTest() {
  const saved = {
    rule: 'rule-1',
    version: 1,
    body: { name: 'always garden.water', ruling: 'allow' },
    words: 'Allow watering the tomato bed.',
  } as const;

  const Added = (): ReactNode => <RuleAdded saved={saved} />;

  const module: WebModule<string> = {
    name: 'garden',
    routes: (root) => [
      createRoute({ getParentRoute: () => root, path: '/added', component: Added }),
    ],
    watches: [{ eventKindPrefix: 'events.erased', operations: ['rules.list'] }],
  };

  return {
    stub: buildStubNixie({
      'kernel.actors': [],
      'rules.list': [
        buildMockListedRule({
          rule: 'rule-1',
          version: 1,
          words: { words: 'Allow watering the tomato bed, as listed.' },
        }),
      ],
    }),
    module,
  };
}

test('it drops the words of the rule it added, and the button to undo it, once you forget the rule', async () => {
  const ctx = setupTest();
  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/added' });

  await rendered.findByText(/as listed/u);

  ctx.stub.updateValue('rules.list', []);

  await rendered.readAgainAfterErase('rules.list');
  await rendered.findByText('The rule is gone. nixie asks you again.');

  expect({
    words: rendered.queryByText(/tomato bed/u),
    undo: rendered.queryByRole('button', { name: 'Undo' }),
  }).toStrictEqual({ words: null, undo: null });
});

test('it drops the words of a rule that you forgot before the page read the rules', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('rules.list', []);

  const rendered = renderLivePages({ stub: ctx.stub, module: ctx.module, path: '/added' });

  await rendered.findByText('The rule is gone. nixie asks you again.');

  expect(rendered.queryByText(/tomato bed/u)).toBeNull();
});
