import { expect, test } from 'bun:test';
import { os } from '@orpc/server';
import { collectRepeatedMiddleware } from './collect-repeated-middleware';

test('it names the procedures that hold one middleware twice', () => {
  const logged = os.middleware((call) => call.next());
  const base = os.use(logged);

  const router = {
    garden: {
      water: base.handler(() => 'watered'),
      dig: base.use(logged).handler(() => 'dug'),
    },
    shed: base.router({ open: base.handler(() => 'open') }),
  };

  expect(collectRepeatedMiddleware(router)).toStrictEqual(['garden.dig', 'shed.open']);
});

test('it names nothing for a router whose procedures hold each middleware once', () => {
  const logged = os.middleware((call) => call.next());
  const timed = os.middleware((call) => call.next());

  const router = {
    water: os
      .use(logged)
      .use(timed)
      .handler(() => 'watered'),
  };

  expect(collectRepeatedMiddleware(router)).toStrictEqual([]);
});
