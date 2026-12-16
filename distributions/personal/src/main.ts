import { start } from '@heynixie/core';
import { createMemoryStore, fakeClock, fixedPolicy } from '@heynixie/fixtures';
import { personal } from './personal.ts';

// A runnable example: start the distribution, run one program, print the activity and stop.
const store = createMemoryStore();

const server = start(personal({ store, clock: fakeClock('2030-04-01T08:00:00Z') }), {
  policy: fixedPolicy({ 'notebook.search': 'allow', 'reminders.set': 'allow' }),
});

const app = await server.ready;

await store
  .space('notes')
  .put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });

await store.space('notes').put({ id: 'note-kitchen', title: 'Descale the kettle', tag: 'kitchen' });

const run = await app.forActor({ id: 'owner-example', role: 'owner' }).run(async (api) => {
  const [first] = await api.notebook.search({ tag: 'orchard' });

  return first === undefined
    ? []
    : api.reminders.set({ text: first.title, at: '2030-04-08T09:00:00Z' });
});

process.stdout.write(`${JSON.stringify({ run, activity: app.owner.activity() }, null, 2)}\n`);

const report = await server.stop();

process.stdout.write(`${JSON.stringify(report)}\n`);
