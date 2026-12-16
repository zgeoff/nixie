import type { Clock } from '@heynixie/core';
import type { startHeadless } from './start-headless.ts';

type HeadlessApp = Awaited<ReturnType<typeof startHeadless>['ready']>;

const scheduler = { id: 'scheduler', role: 'system' };
const owner = { id: 'owner', role: 'owner' };

export function buildHeadlessCallers(app: HeadlessApp, clock: Clock) {
  const ticker = app.forActor(scheduler, ['mail.send']);

  return {
    caller: app.forActor(owner, ['mail.sent']),
    owner: app.owner,
    tick: () =>
      ticker.run((api) =>
        api.mail.send({
          to: 'owner@example.test',
          subject: 'Daily digest',
          body: `Digest for ${clock.now().toISOString()}`,
        }),
      ),
  };
}
