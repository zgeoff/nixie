// The heavy test's nixie process. act: install nixie, schedule a job, set three reminders, and die
// inside the write that fires the second reminder, before its commit. resume: start again once the
// third is overdue, set a fourth, and print the state once a later pass has delivered the fourth.
import { writeSync } from 'node:fs';
import { startReminderHost } from './start-reminder-host.ts';

const checkMs = 50;

// About 10 s, well inside the heavy lane's limit, so a delivery that never comes fails with its state.
const checks = 200;
const [mode = '', dataPath = '', laterDueAtText = ''] = process.argv.slice(2);

if (mode === 'act') {
  let laterDueAtMs = Number.POSITIVE_INFINITY;

  const started = await startReminderHost(dataPath, (timers) => {
    const fired = timers.filter(
      (timer) => timer.key.startsWith('reminders/') && timer.state !== 'pending',
    );

    if (fired.length < 2) {
      return;
    }

    // Written straight to the descriptor, since the process dies before a buffered write flushes.
    writeSync(
      1,
      `${JSON.stringify({ laterDueAtMs, laterPending: Date.now() < laterDueAtMs, timers })}\n`,
    );

    process.kill(process.pid, 'SIGKILL');
  });

  const nowMs = Date.now();

  laterDueAtMs = nowMs + 3500;

  await started.scheduleJob('Check the gutters', nowMs + 200);
  await started.setReminder('Sweep the porch', nowMs + 200);
  await started.setReminder('Water the ferns', nowMs + 1200);
  await started.setReminder('Call the plumber', laterDueAtMs);
  await Bun.sleep(checkMs * checks);

  throw new Error('the second reminder never fired, so the fault point never ran');
}

if (mode === 'resume') {
  const laterDueAtMs = Number(laterDueAtText);

  // Two seconds past its time, longer than a scheduler pass, so the restart finds it overdue.
  await Bun.sleep(Math.max(0, laterDueAtMs + 2000 - Date.now()));

  const started = await startReminderHost(dataPath, null);

  // Due after the restart's first pass, so its delivery means a later pass ran over the others.
  await started.setReminder('Feed the cat', Date.now() + 1500);

  let state = await started.readState();

  let checked = 0;

  while (!state.texts.includes('Feed the cat')) {
    checked += 1;

    if (checked > checks) {
      throw new Error(`the third reminder never arrived: ${JSON.stringify(state)}`);
    }

    await Bun.sleep(checkMs);

    state = await started.readState();
  }

  await started.stop();

  console.log(JSON.stringify(state));
}
