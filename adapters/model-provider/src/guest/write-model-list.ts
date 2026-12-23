import { renderModelList } from './render-model-list.ts';

// Run it after an update of the provider package, with bun run models:list.
await Bun.write(new URL('../providers/models.json', import.meta.url), renderModelList());
