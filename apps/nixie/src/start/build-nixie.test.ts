import { expect, onTestFinished, test } from 'bun:test';
import { listOperations } from '@heynixie/kernel';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { systemClock } from '@zgeoff/std';
import type { NixieCodeRunner } from '../code/build-code-feature.ts';
import { buildNixie } from './build-nixie.ts';
import { LONG_QUESTION_OPERATIONS } from './constants.ts';
import { findConsentIssue } from './find-consent-issue.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';

function setupTest() {
  return {
    build: (code?: NixieCodeRunner) => {
      const built = buildNixie(buildMockActors(), {
        zone: 'UTC',
        clock: systemClock,
        ids: systemIDs,
        ...(code === undefined ? {} : { code }),
      });

      onTestFinished(() => built.closeSearch());

      return built;
    },
  };
}

test("it reads a card's file line through the files service, so the card names the file", () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.readFileFacts).toBe(built.built.files.readFileFacts);
});

test('it scrubs every result through the vault, so a known secret never stays in what nixie keeps', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.scrubText).toBe(built.built.vault.scrubText);
});

test('it keeps what each action returned for a year', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.resultsKeptMs).toBe(31_536_000_000);
});

test('it turns on the sandboxes service beside the others when a code image is set, so each code run gets a sandbox', () => {
  const ctx = setupTest();
  const built = ctx.build({ runtime: createFakeRuntime().runtime, image: 'nixie-code' });

  expect(built.services.map((service) => service.key)).toStrictEqual([
    'timers',
    'sandboxes',
    'files',
    'secrets',
    'agent',
  ]);
});

test('it turns on the timers, the files, the secrets and the agent service, and no sandboxes service with no code image, so reminders, jobs, files, secrets and turns run with no loop code in the app', () => {
  const ctx = setupTest();
  const built = ctx.build();

  expect(built.services.map((service) => service.key)).toStrictEqual([
    'timers',
    'files',
    'secrets',
    'agent',
  ]);
});

test('it gives the conversation the activity, and never the value of a past result, and a task neither', () => {
  const ctx = setupTest();
  const built = ctx.build();

  const conversation = new Set(built.capabilities.forKind('conversation'));
  const tasks = new Set(built.built.assistant.taskTools.map((tool) => tool.operation));

  expect({
    conversation: ['kernel.activity', 'kernel.result'].map((operation) =>
      conversation.has(operation),
    ),
    tasks: ['kernel.activity', 'kernel.result'].map((operation) => tasks.has(operation)),
  }).toStrictEqual({ conversation: [true, false], tasks: [false, false] });
});

test('it installs every operation the consent config waits 14 days on', () => {
  const ctx = setupTest();
  const built = ctx.build();

  const installed = listOperations(built.features, built.services).map(
    (listed) => listed.operation,
  );

  expect(findConsentIssue(LONG_QUESTION_OPERATIONS, installed)).toBeNull();
});
