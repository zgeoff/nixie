import { expect, onTestFinished, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startFirstHour } from './start-first-hour.ts';

async function setupTest() {
  const small = await startFirstHour(Date.UTC(2031, 2, 3, 9));

  onTestFinished(() => small.dispose());

  return small;
}

test('it signs in to the small distribution with a host code, and asks nobody', async () => {
  const ctx = await setupTest();
  const issued = await ctx.hostCommands.act('devices.issue-operator-code', {});

  invariant(issued.kind === 'done', `the code ended ${JSON.stringify(issued)}`);

  const enrolled = await ctx.signIn.act('devices.enrol', {
    clientActionID: 'first-sign-in',
    code: issued.value.code,
    deviceName: 'the kitchen tablet',
  });

  invariant(
    enrolled.kind === 'done' && enrolled.value.kind === 'enrolled',
    `the sign-in ended ${JSON.stringify(enrolled)}`,
  );

  const session = await ctx.checkToken(enrolled.value.token);
  const devices = await ctx.you.act('devices.list', {});
  const questions = await ctx.you.act('kernel.questions', {});

  expect({ session, devices, questions }).toStrictEqual({
    session: {
      kind: 'live',
      sessionID: enrolled.value.sessionID,
      sessionKind: 'app',
      lock: 'open',
    },
    devices: {
      kind: 'done',
      actionID: expect.any(String),
      value: [
        {
          sessionID: enrolled.value.sessionID,
          deviceName: 'the kitchen tablet',
          createdAtMs: Date.UTC(2031, 2, 3, 9),
          lastUsedAtMs: Date.UTC(2031, 2, 3, 9),
          sessionKind: 'app',
          isThisOne: false,
          issuedOn: null,
          lock: 'open',
        },
      ],
      sources: [{ type: 'devices.session', id: enrolled.value.sessionID }],
    },
    questions: { kind: 'done', actionID: expect.any(String), value: [], sources: [] },
  });
});
