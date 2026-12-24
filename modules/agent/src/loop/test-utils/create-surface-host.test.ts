import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { createSurfaceHost } from './create-surface-host.ts';

test('it words a time in the zone it is given, over a read of the host', async () => {
  const testHost = await startTestHost({ features: [] });

  const host = createSurfaceHost({ host: testHost.host, zone: 'Australia/Sydney' });
  const schema = z.toJSONSchema(z.object({ plantedAtMs: field.time() }));

  const shown = await host.read((wired) =>
    host.words.resolveOutput(schema, { plantedAtMs: 0 }, { threadID: null, wired }),
  );

  expect(shown).toStrictEqual({
    value: { plantedAtMs: '1970-01-01T10:00:00+10:00 (Thursday)' },
    files: [],
    outside: [],
    modelTexts: [],
  });
});

test('it words a time with no weekday for a reader that asks for exact times', async () => {
  const testHost = await startTestHost({ features: [] });

  const host = createSurfaceHost({ host: testHost.host, zone: 'Australia/Sydney' });
  const schema = z.toJSONSchema(z.object({ plantedAtMs: field.time() }));

  const shown = await host.read((wired) =>
    host.words.resolveOutput(schema, { plantedAtMs: 0 }, { threadID: null, times: 'exact', wired }),
  );

  expect(shown.value).toStrictEqual({ plantedAtMs: '1970-01-01T10:00:00+10:00' });
});
