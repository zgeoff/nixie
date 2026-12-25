import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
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

test('it leaves out a command that you approved for files that changed since', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.run') });

  await ctx.assistant.act('computer.write-file', { path: 'job.sh', text: 'echo tide' });
  await ctx.assistant.act('computer.run', { command: 'bash job.sh' });
  await ctx.assistant.act('computer.write-file', { path: 'job.sh', text: 'echo ebb' });
  await ctx.approve();

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['write-file', 'write-file']);
});

test('it runs a command that you approved after another was left out, which changed no file', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.run') });

  await ctx.assistant.act('computer.run', { command: 'cat early.md' });
  await ctx.assistant.act('computer.write-file', { path: 'notes.md', text: 'tide' });
  await ctx.assistant.act('computer.run', { command: 'cat notes.md' });

  // the oldest card first, whose command is left out
  await ctx.approve();

  await waitForQuiet();

  await ctx.approve();

  await waitFor(() => {
    expect(ctx.desktop.asked).toMatchObject([
      { kind: 'write-file' },
      { kind: 'run', command: 'cat notes.md' },
    ]);
  });
});

test('it gives up on a silent desktop 30 seconds past the limit of the command', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.reply = (ask) => (ask.kind === 'run' ? new Promise(() => {}) : null);

  const running = ctx.assistant.act('computer.run', { command: 'ls', timeoutSeconds: 10 });

  await waitFor(() => {
    expect(ctx.desktop.asked).toHaveLength(1);
  });

  ctx.clock.advance(39_999);

  await waitForQuiet();

  const early = [...ctx.desktop.gaveUp];

  ctx.clock.advance(1);

  const ran = await running;

  expect(early).toBeEmpty();
  expect(ran).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
});

test('it refuses a command behind one that failed, which may have changed files', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.reply = (ask) => {
    if (ask.kind === 'run') {
      ctx.desktop.end();
    }

    return null;
  };

  const [failed, waited] = await Promise.all([
    ctx.assistant.act('computer.run', { command: 'rm notes.md' }),
    ctx.assistant.act('computer.run', { command: 'cat notes.md' }),
  ]);

  expect(failed).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(waited).toMatchObject({ kind: 'refused', refusal: { kind: 'files-changed' } });
});

test('it leaves out a command that you approved for files that a download changed since', async () => {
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

  await ctx.approve();

  await waitForQuiet();

  expect(ctx.desktop.asked.map((ask) => ask.kind)).toStrictEqual(['open', 'download']);
});

test('it exports a file that changed while its card was open', async () => {
  const ctx = await startComputerHost({ policy: askAbout('computer.export-file') });

  await ctx.assistant.act('computer.write-file', { path: 'notes.md', text: 'tide' });
  await ctx.assistant.act('computer.export-file', { path: 'notes.md' });
  await ctx.assistant.act('computer.write-file', { path: 'notes.md', text: 'ebb' });
  await ctx.approve();

  await waitFor(() => {
    expect(ctx.desktop.asked.at(-1)).toMatchObject({ kind: 'read-file', path: 'notes.md' });
  });
});
