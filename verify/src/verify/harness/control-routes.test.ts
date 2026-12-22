import { expect, test } from 'bun:test';
import { controlRoutes } from './control-routes.ts';

test('#addReply rejects a reminder due past the dates that JavaScript holds', () => {
  const reply = {
    text: 'The reminder is set.',
    reminder: { text: 'Check the bees', inMinutes: 1_000_000_000_000 },
  };

  expect(controlRoutes.addReply.input.safeParse(reply).success).toBe(false);
});
