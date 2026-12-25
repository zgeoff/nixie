import { expect, test } from 'bun:test';
import { collectUndeclaredImports } from './collect-undeclared-imports.ts';

test('it names each package that is imported and not declared, once', () => {
  const code = [
    "import { z } from 'zod';",
    "import { shelf } from '@example/shelf/parts';",
    "import { lamp } from '@example/lamp';",
    "export { other } from '@example/lamp/more';",
    "import { join } from 'node:path';",
    'export const all = [z, shelf, lamp, join];',
  ].join('\n');

  expect(collectUndeclaredImports(code, ['zod', '@example/shelf'])).toStrictEqual([
    '@example/lamp',
  ]);
});
