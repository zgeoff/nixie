import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { askAbout } from '../test-utils/ask-about.ts';
import { buildControl } from '../test-utils/build-control.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it runs a command in the shell and gives its output', async () => {
  const ctx = await startComputerHost();
  const ran = await ctx.assistant.act('computer.run', { command: 'ls -la' });

  expect(ran).toMatchObject({
    kind: 'done',
    value: {
      exitCode: 0,
      hasTimedOut: false,
      stdout: 'ran ls -la',
      stderr: '',
      seconds: 0.1,
      isNewDisk: true,
    },
  });

  expect(ctx.desktop.asked).toStrictEqual([
    { kind: 'run', command: 'ls -la', timeLimitMs: 60_000, maxOutputBytes: 65_536 },
  ]);
});

test('it runs a command that you approved', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.run') });

  await ctx.assistant.act('computer.run', { command: 'ls' });
  await ctx.approve();

  await waitFor(() => {
    expect(ctx.desktop.asked).toHaveLength(1);
  });
});

test('it refuses a command that you approved for files that changed since', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.run') });

  await ctx.assistant.act('computer.write-file', { path: 'job.sh', text: 'echo tide' });
  await ctx.assistant.act('computer.run', { command: 'bash job.sh' });
  await ctx.assistant.act('computer.write-file', { path: 'job.sh', text: 'echo ebb' });

  const answered = await ctx.approve();

  expect(answered).toMatchObject({
    kind: 'done',
    value: { result: { kind: 'refused', refusal: { kind: 'files-changed' } } },
  });

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['write-file', 'write-file']);
});

test('it counts files as changed by a command that failed with no answer', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.export-file') });

  await ctx.assistant.act('computer.write-file', { path: 'notes.md', text: 'tide' });
  await ctx.assistant.act('computer.export-file', { path: 'notes.md' });

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'run') {
      ctx.desktop.end();
    }

    return null;
  };

  const ran = await ctx.assistant.act('computer.run', { command: 'rm notes.md' });
  const answered = await ctx.approve();

  expect(ran).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });

  expect(answered).toMatchObject({
    value: { result: { kind: 'refused', refusal: { kind: 'files-changed' } } },
  });
});

test('it refuses a command that you approved for files that a download changed since', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.run') });

  ctx.desktop.web.set('https://tide.example/', {
    controls: [buildControl({ control: 'E1', role: 'link', name: 'Tides', isPlainLink: true })],
  });

  const opened = await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  invariant(opened.kind === 'done', 'the page opens');

  await ctx.assistant.act('computer.run', { command: 'bash downloads/tides.csv' });

  await ctx.assistant.act('computer.browser-download', {
    viewID: opened.value.viewID,
    control: 'E1',
  });

  const answered = await ctx.approve();

  expect(answered).toMatchObject({
    value: { result: { kind: 'refused', refusal: { kind: 'files-changed' } } },
  });
});
