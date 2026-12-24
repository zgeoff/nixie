import { buildConfigSchema } from './build-config-schema.ts';

await Bun.write(Bun.stdout, `${JSON.stringify(buildConfigSchema(), null, 2)}\n`);
