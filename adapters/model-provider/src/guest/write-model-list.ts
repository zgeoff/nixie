import { listModels } from './list-models.ts';

// Run it after an update of the provider package: bun run models:list in adapters/model-provider.
const path = new URL('../providers/models.json', import.meta.url);

await Bun.write(path, `${JSON.stringify(listModels())}\n`);
