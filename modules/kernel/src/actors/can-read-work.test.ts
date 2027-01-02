import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { buildTestGarden } from '../kernel-ops/test-utils/build-test-garden.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Actor, PolicyInput, QuestionID } from '../types.ts';

async function setupTest() {
  const ports = createKernelPorts();
  const decisions: PolicyInput[] = [];

  const kernel = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [],
    ports,
    authority: {
      questionAccess: (id, action) =>
        action.work?.audience.includes(id) === true ? 'answer' : 'hidden',
    },
    policy: (_wired, input) => {
      decisions.push(input);

      const needsApproval = input.operation === 'garden.plant' && input.check.kind === 'new';

      return Promise.resolve({
        kind: needsApproval ? 'ask' : 'allow',
        reason: { text: 'check the planting', credits: [] },
      });
    },
  });

  const create = (label: string) =>
    kernel.host.writePorts((wired) => ports.createActor(wired, label));

  const worker = await create('Gardener');
  const first = await create('West');
  const second = await create('East');

  return {
    ports,
    kernel,
    worker,
    first,
    second,
    decisions,
    restart: () => kernel.restart([buildTestGarden({ label: 'a bed' })]),
    plant: async (member: Actor, name: string) => {
      const capability = kernel.host.capability(worker, ['garden.plant'], {
        work: { caller: 'private', requesterID: member.id, audience: [member.id] },
      });

      const result = await capability.act('garden.plant', { name });

      invariant(result.kind === 'asked', result.kind);

      return result;
    },
    approve: async (running: typeof kernel, member: Actor, questionID: QuestionID) => {
      const capability = running.host.capability(member, ['kernel.questions', 'kernel.answer']);

      const list = await capability.act('kernel.questions', { questionID });

      invariant(list.kind === 'done');

      const card = list.value[0]?.description;

      invariant(card?.kind === 'drawn');

      return capability.act('kernel.answer', {
        questionID,
        seenDescriptionVersion: card.version,
        choice: 'approve',
      });
    },
  };
}

test('it retires one requester after a restart without ending another request to the same worker', async () => {
  const ctx = await setupTest();
  const first = await ctx.plant(ctx.first, 'lavender');
  const second = await ctx.plant(ctx.second, 'iris');
  const restarted = await ctx.restart();

  await restarted.host.writePorts((wired) => ctx.ports.retireActor(wired, ctx.first.id));

  const viewer = restarted.host.capability(ctx.second, [
    'kernel.activity',
    'kernel.questions',
    'kernel.result',
  ]);

  const hidden = await viewer.act('kernel.result', { actionID: first.actionID });
  const open = await viewer.act('kernel.questions', { state: 'open' });
  const activity = await viewer.act('kernel.activity', { actionID: first.actionID });
  const answer = await ctx.approve(restarted, ctx.second, second.questionID);

  const decision = ctx.decisions.findLast((input) => input.operation === 'garden.plant');

  expect({
    hidden,
    open: open.kind === 'done' && open.value.map((question) => question.id),
    activity: activity.kind === 'done' && activity.value.records,
    answer: answer.kind === 'done' && answer.value.kind,
    actor: decision?.actor.id,
    work: decision?.work,
    approver: decision?.check.kind === 'answer' && decision.check.answeredBy.id,
  }).toStrictEqual({
    hidden: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: { code: 'unknown-action' },
      sentence: 'There is no such action.',
    },
    open: [second.questionID],
    activity: [],
    answer: 'answered',
    actor: ctx.worker.id,
    work: { caller: 'private', requesterID: ctx.second.id, audience: [ctx.second.id] },
    approver: ctx.second.id,
  });
});

test('it keeps the approval record and its returned value with the original audience', async () => {
  const ctx = await setupTest();
  const pending = await ctx.plant(ctx.first, 'thyme');
  const approved = await ctx.approve(ctx.kernel, ctx.first, pending.questionID);

  invariant(approved.kind === 'done');

  const read = async (actor: Actor) => {
    const viewer = ctx.kernel.host.capability(actor, ['kernel.activity', 'kernel.result']);

    const result = await viewer.act('kernel.result', { actionID: approved.actionID });
    const page = await viewer.act('kernel.activity', { actionID: approved.actionID });

    invariant(page.kind === 'done');

    return { kind: result.kind, count: page.value.records.length };
  };

  expect({ own: await read(ctx.first), other: await read(ctx.second) }).toStrictEqual({
    own: { kind: 'done', count: 1 },
    other: { kind: 'refused', count: 0 },
  });
});

test('it hides scoped results when the worker returns under different resource limits', async () => {
  const ctx = await setupTest();

  const work = { caller: 'private', requesterID: ctx.first.id, audience: [ctx.first.id] };

  const actor = (bed: string) =>
    ctx.kernel.host.capability(ctx.worker, ['garden.plant', 'kernel.result', 'kernel.activity'], {
      work,
      onlyUses: [{ type: 'garden.bed', in: [bed] }],
    });

  const first = await actor('south').act('garden.plant', { name: 'poppy' }, { once: 'sow' });

  invariant(first.kind === 'asked');

  const other = actor('north');

  const found = await other.findAction('garden.plant', 'sow');
  const result = await other.act('kernel.result', { actionID: first.actionID });
  const activity = await other.act('kernel.activity', { actionID: first.actionID });

  expect({
    kind: result.kind,
    found,
    records: activity.kind === 'done' && activity.value.records,
  }).toStrictEqual({ kind: 'refused', found: null, records: [] });
});

test('it keeps the same worker from withdrawing a proposal for a different member', async () => {
  const ctx = await setupTest();
  const proposal = await ctx.plant(ctx.first, 'lilac');

  const withdraw = (member: Actor) =>
    ctx.kernel.host
      .capability(ctx.worker, ['kernel.withdraw'], {
        work: { caller: 'private', requesterID: member.id, audience: [member.id] },
      })
      .act('kernel.withdraw', { proposalID: proposal.shortID });

  const other = await withdraw(ctx.second);
  const actual = await withdraw(ctx.first);

  expect({ other, actual }).toMatchObject({
    other: { kind: 'refused', refusal: { code: 'not-yours' } },
    actual: { kind: 'done', value: { status: 'withdrawn' } },
  });
});
