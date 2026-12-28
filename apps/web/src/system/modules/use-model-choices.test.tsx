import { expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren, ReactNode } from 'react';
import type { WebModule } from './types.ts';
import { useModelChoices } from './use-model-choices.ts';
import { WebModulesContext } from './web-modules-context.ts';

function setupTest() {
  const modules: readonly WebModule<string>[] = [
    {
      name: 'quarry',
      useModelChoices: () => [{ provider: 'north', model: 'pebble', name: 'Pebble' }],
    },
    { name: 'shed' },
    {
      name: 'garden',
      useModelChoices: () => [{ provider: 'south', model: 'fern', name: 'Fern' }],
    },
  ];

  const wrapper = (props: PropsWithChildren): ReactNode => (
    <WebModulesContext value={modules}>{props.children}</WebModulesContext>
  );

  return { renderChoices: () => renderHook(useModelChoices, { wrapper }) };
}

test('it offers the models of each module that has some', () => {
  const ctx = setupTest();
  const rendered = ctx.renderChoices();

  expect(rendered.result.current).toStrictEqual([
    { provider: 'north', model: 'pebble', name: 'Pebble' },
    { provider: 'south', model: 'fern', name: 'Fern' },
  ]);
});
