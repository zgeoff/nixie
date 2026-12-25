import { expect, test } from 'bun:test';
import { collectStoodInFor } from './collect-stood-in-for.ts';

function setupTest() {
  return {
    buildWritten: (name: string, retiredAtMs: number | null) => ({
      name,
      version: `v-${name}`,
      files: {},
      writtenAtMs: 1000,
      retiredAtMs,
      isUndone: false,
      sourceSequences: [],
    }),
    buildAct: (name: string, text: string) => ({
      what: `skill ${name}`,
      operation: 'skills.write' as const,
      input: { name, files: [{ path: 'SKILL.md', text }] },
    }),
  };
}

test("#collectStoodInFor takes the owner's skills whose name the assistant holds, as the checks pass them", () => {
  const ctx = setupTest();

  const taken = collectStoodInFor(
    [
      ctx.buildAct(
        'garden',
        '---\r\nname: garden\r\ndescription: Plans a bed.\r\n---\r\nWater.\r\n',
      ),
      ctx.buildAct('cellar', '---\nname: cellar\ndescription: Turns bottles.\n---\nTurn.\n'),
      ctx.buildAct('attic', '---\nname: attic\ndescription: Airs the attic.\n---\nAir it.\n'),
      ctx.buildAct('orchard', 'no header'),
    ],
    [
      ctx.buildWritten('garden', null),
      ctx.buildWritten('cellar', 2000),
      ctx.buildWritten('orchard', null),
    ],
  );

  expect(taken).toStrictEqual([
    {
      name: 'garden',
      version: expect.stringMatching(/^[0-9a-f]{64}$/u),
      files: { 'SKILL.md': '---\nname: garden\ndescription: Plans a bed.\n---\nWater.\n' },
      writtenAtMs: 1000,
      retiredAtMs: null,
      isUndone: false,
      sourceSequences: [],
    },
  ]);
});
