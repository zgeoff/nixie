import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { modelPricesSchema } from '@heynixie/models/prices';
import { z } from 'zod';
import { loadProxyConfig } from './load-proxy-config';

test("it gives the preview's route $2 of spend a day and a month, with no raise past it", async () => {
  const config = await loadProxyConfig(
    join(import.meta.dir, '../../../../preview/model-gateway.yaml'),
  );

  expect(config.providers).toStrictEqual({
    anthropic: { limits: { day: 2, month: 2, dayCap: 2 } },
  });
});

test("it prices the preview's route as nixie's preview profile prices its model", async () => {
  const profileSchema = z.object({ model: z.string(), prices: modelPricesSchema });

  const previewSchema = z.object({
    models: z.object({ profiles: z.object({ preview: profileSchema }) }),
  });

  const text = await Bun.file(join(import.meta.dir, '../../../../preview/config.yaml')).text();

  const preview = previewSchema.parse(Bun.YAML.parse(text));

  const config = await loadProxyConfig(
    join(import.meta.dir, '../../../../preview/model-gateway.yaml'),
  );

  expect(config.routes['preview']).toMatchObject(preview.models.profiles.preview);
});
