import { test } from 'bun:test';
import { commitScopeCases } from './test-utils/commit-scope-cases.ts';
import { createTestStore } from './test-utils/create-test-store.ts';
import { storeContractCases } from './test-utils/store-contract-cases.ts';

test.each([...storeContractCases, ...commitScopeCases])('#createStore $name', (storeCase) =>
  storeCase.run((setup) =>
    createTestStore(setup.owners, { onCommitHookError: setup.onCommitHookError }),
  ),
);
