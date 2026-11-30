import { expect, test } from 'bun:test';
import { buildTestClient } from '../test-utils/build-test-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';

test.each(['read', 'counts', 'raise', 'setCount'] as const)(
  'it answers FEATURE_OFF to spend.%s when no spend feature is mounted',
  async (procedure) => {
    const api = await startTestAPI();
    const owner = await createDeviceSession(api.context, 'laptop');

    const client = buildTestClient(api.url, owner.token, 'https://nixie.example.org');

    const answers = {
      read: () => client.spend.read({}),
      counts: () => client.spend.counts({}),
      raise: () => client.spend.raise({ start: '2026-11-13', turns: 5 }),
      setCount: () =>
        client.spend.setCount({ route: 'plan', period: 'day', start: '2026-11-13', dollars: 1 }),
    };

    const answer = answers[procedure]();

    await Promise.allSettled([answer]);

    expect(answer).rejects.toMatchObject({ code: 'FEATURE_OFF', data: { feature: 'spend' } });
  },
);
