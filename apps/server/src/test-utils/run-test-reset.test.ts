import { expect, onTestFinished, test } from 'bun:test';
import { stat } from 'node:fs/promises';
import { waitForCondition } from '@heynixie/testing';
import { createTestClient } from './create-test-client';
import { runHostCommand } from './run-host-command';
import { runTestReset } from './run-test-reset';
import { startInProcessNixie } from './start-in-process-nixie';

test('it resets nixie and starts it again on the same data directory', async () => {
  const nixie = await startInProcessNixie();

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie);

  expect(reset.command.exitCode).toBe(0);
  expect(reset.serverExit).toBe(0);
  expect(reset.lastSequence).toBeGreaterThan(0);
  expect(reset.again.dataDir).toBe(nixie.dataDir);
});

test('it runs the reset that its flags name, and starts nixie again', async () => {
  const nixie = await startInProcessNixie();

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie, ['--only', 'conversations', '--yes']);

  expect(reset.command.exitCode).toBe(0);
  expect(reset.command.stdout).toStartWith('nixie removed ');
  expect(reset.serverExit).toBe(0);
});

test('it connects a signed-out client to the server started again', async () => {
  const nixie = await startInProcessNixie();

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie);
  const code = await runHostCommand(nixie.configPath, ['enrol-code']);

  const enrolled = await reset.connect().sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: code.stdout.split('\n')[0] ?? '',
    deviceName: 'tablet',
    tokenDelivery: 'bearer',
  });

  expect(enrolled.token).toBeString();
});

test('it stops the server started again and reads its records', async () => {
  const nixie = await startInProcessNixie();

  await nixie.waitForLogEvent('ready');

  const reset = await runTestReset(nixie);
  const run = await reset.stop();

  expect(run.exitCode).toBe(0);

  expect(run.records.at(0)).toMatchObject({
    sequence: reset.lastSequence + 1,
    kind: 'definitions_seeded',
  });
});

test('it lets a reset that outlasts its test end before the cleanup stops nixie', async () => {
  const gate = Promise.withResolvers<void>();

  onTestFinished(() => {
    gate.resolve();
  });

  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  nixie.guest.addReplies({ text: 'The ferry leaves at six.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'When does the ferry leave?',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const reset = runTestReset(nixie);

  await nixie.waitForLogEvent('reset.started');

  onTestFinished(async () => {
    expect(Bun.peek.status(reset)).toBe('pending');
    expect(nixie.readLogEvents()).toPartiallyContain({ event: 'reset.finished' });

    await expect(stat(nixie.directory)).rejects.toThrow();
  });
});

test('it stops each server that a reset outlasting its test started before it removes their data', async () => {
  const gate = Promise.withResolvers<void>();

  onTestFinished(() => {
    gate.resolve();
  });

  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  nixie.guest.addReplies({ text: 'The bakery opens at seven.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'When does the bakery open?',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const reset = runTestReset(nixie);

  await nixie.waitForLogEvent('reset.started');

  onTestFinished(() => {
    const runs = nixie.readRuns();

    expect(runs.map((run) => Bun.peek(run.exited))).toStrictEqual([0, 0]);

    expect(runs.flatMap((run) => run.readLogEvents())).not.toPartiallyContain({
      event: 'command.failed',
    });

    expect(Bun.peek.status(reset)).toBe('pending');
  });
});
