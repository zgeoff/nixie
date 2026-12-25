import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { modelsModule } from './models-module.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

test('it reads the name of each provider', async () => {
  const stub = buildStubNixie({
    'models.read': {
      providers: [
        buildMockProvider({ id: 'orchard', name: 'The orchard' }),
        buildMockProvider({ id: 'shed', name: 'The shed' }),
      ],
      conversation: { choice: null, waiting: null },
      task: { choice: null, waiting: null },
      small: null,
      taskModels: {},
      contextWindows: { conversation: null, task: null },
      copies: null,
      issues: [],
    },
  });

  const names = await modelsModule.readProviderNames?.((name, input) =>
    runRead(stub.nixie, name, input),
  );

  expect(names).toStrictEqual(
    new Map([
      ['orchard', 'The orchard'],
      ['shed', 'The shed'],
    ]),
  );
});
