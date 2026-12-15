import { host } from '@heynixie/core';
import { fakeClock, fixedPolicy, openMemoryStore } from '@heynixie/fixtures';
import { assemblePersonal } from './assemble-personal.ts';

// A runnable example: start the distribution, run one program, print the activity and stop.
const server = host(async (life) => {
  const store = await life.take(() => openMemoryStore());

  await store
    .space('notes')
    .put({ id: 'note-orchard', title: 'Prune the pear trees', tag: 'orchard' });

  await store
    .space('notes')
    .put({ id: 'note-kitchen', title: 'Descale the kettle', tag: 'kitchen' });

  const app = assemblePersonal({
    store,
    clock: fakeClock('2030-04-01T08:00:00Z'),
    policy: fixedPolicy({ 'notebook.search': 'allow', 'reminders.set': 'allow' }),
    admit: life.run,
  });

  return { app, caller: app.forActor({ id: 'owner-example', role: 'owner' }) };
});

const started = await server.ready;

const run = await started.caller.run(async (api) => {
  const [first] = await api.notebook.search({ tag: 'orchard' });

  return first === undefined
    ? []
    : await api.reminders.set({ text: first.title, at: '2030-04-08T09:00:00Z' });
});

process.stdout.write(
  `${JSON.stringify({ run, activity: started.app.owner.activity() }, null, 2)}\n`,
);

const report = await server.stop();

process.stdout.write(`${JSON.stringify(report)}\n`);
