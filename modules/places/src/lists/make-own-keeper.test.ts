import { expect, test } from 'bun:test';
import { startPlacesHost } from '../test-utils/start-places-host.ts';

test('it answers for your own places with the time that their feature gives', async () => {
  const ctx = await startPlacesHost();

  const answers = [
    await ctx.readKept('isOwn', 'address', 'ROBIN@home.example'),
    await ctx.readKept('isOwn', 'address', 'sam@home.example'),
  ];

  expect(answers).toStrictEqual([{ sinceSeq: 7 }, null]);
});
