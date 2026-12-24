import { renderModelList } from './render-model-list.ts';

const LIST = new URL('../providers/models.json', import.meta.url);
const DAY = new URL('../providers/models-day.json', import.meta.url);

const text = renderModelList();

const kept = await Bun.file(LIST).text();

// Run it after an update of the provider package, with bun run models:list. The day moves only with
// the list, so the page never calls old prices new.
if (text !== kept) {
  const listedOn = new Date().toISOString().slice(0, 10);

  await Bun.write(LIST, text);
  await Bun.write(DAY, `{ "listedOn": ${JSON.stringify(listedOn)} }\n`);
}
