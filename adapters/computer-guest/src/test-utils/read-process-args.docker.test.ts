import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { readProcessArgs } from './read-process-args.ts';

test('it returns the arguments of the process whose command line holds every text', async () => {
  const child = Bun.spawn(['sleep', '30.0123'], { stdout: 'ignore' });

  onTestFinished(() => {
    child.kill();
  });

  const args = await waitFor(() => readProcessArgs(['sleep', '30.0123']));

  expect(args).toStrictEqual(['sleep', '30.0123']);
});

test('it keeps an argument with spaces in it as one argument', async () => {
  // the shell names its last argument $0 and ignores it; the second command keeps the shell running
  const child = Bun.spawn(['sh', '-c', 'sleep 30; true', 'unused marker with spaces'], {
    stdout: 'ignore',
    detached: true,
  });

  onTestFinished(() => {
    process.kill(-child.pid, 'SIGTERM');
  });

  const args = await waitFor(() => readProcessArgs(['unused marker with spaces']));

  expect(args).toStrictEqual(['sh', '-c', 'sleep 30; true', 'unused marker with spaces']);
});

test('it throws when no running process holds the text', async () => {
  await expect(readProcessArgs(['NO-PROCESS-HOLDS-THIS-TEXT'])).rejects.toThrow(
    /no running process has NO-PROCESS-HOLDS-THIS-TEXT/u,
  );
});
