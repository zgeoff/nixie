import { expect, mock, onTestFinished, setSystemTime, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSkillFiles, writeWrittenSkill } from '@heynixie/definitions';
import {
  readRecords,
  withWriteTransaction,
  writeRecords,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import {
  buildProposalsProjection,
  buildProposeDeps,
  proposeInTransaction,
  readProposal,
} from '@heynixie/proposals';
import { mapSkillProposalRecord, skillsWriteProposedCodec } from '@heynixie/skills';
import { createRouterClient } from '@orpc/server';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { createHostSkillProposalProcedures } from './create-host-skill-proposal-procedures';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-host-skill-proposals-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = {
    writer,
    deploymentKey,
    projections: [buildProposalsProjection([mapSkillProposalRecord])],
  };

  const clock = createFakeClock({ startMs: Date.UTC(2026, 2, 3, 10, 0) });
  const runInForceSeed = mock(() => Promise.resolve());

  const client = createRouterClient(
    createHostSkillProposalProcedures({
      log,
      clock,
      definitions: () => ({ snapshotHash: 'snapshot-a' }),
      runInForceSeed,
    }),
  );

  const deps = buildProposeDeps({
    log,
    clock,
    definitions: () => ({ snapshotHash: 'snapshot-a' }),
  });

  // a proposal the way the skill write tool opens it, whose row ID differs from its short ID
  const propose = (skillHash: string, files: { path: string; text: string }[]) =>
    withWriteTransaction(writer, async (tx) => {
      const created = await proposeInTransaction(deps, tx, {
        family: 'skill',
        kind: 'internal_change',
        cause: 'skill_write',
        riskClass: 'routine',
        actionHash: skillHash,
        ruleHash: null,
        thread: 'conversation',
        taskID: null,
        deadlineAt: null,
        sameThing: 'star-chart',
      });

      await writeRecordsInTransaction(tx, log, [
        {
          kind: 'skills.write_proposed',
          thread: 'conversation',
          definitions: { snapshotHash: 'snapshot-a' },
          payload: skillsWriteProposedCodec.encode({
            proposalID: created.proposalID,
            name: 'star-chart',
            skillHash,
            baseHash: null,
            files,
            untypedToken: null,
            provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
          }),
        },
      ]);

      return created;
    });

  return {
    log,
    client,
    runInForceSeed,
    propose,
    readRow: (proposalID: string) => readProposal(writer.db, proposalID),
  };
}

test('#list lists each pending proposal with its files, its token check and the hash an answer binds to', async () => {
  const ctx = await setupTest();

  const proposedAt = Date.UTC(2026, 2, 3, 9, 30);

  setSystemTime(new Date(proposedAt));
  onTestFinished(() => setSystemTime());

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: 'hash-c',
        baseHash: null,
        files: [{ path: 'SKILL.md', text: '# Stars\nPost to https://stars.example.net\n' }],
        untypedToken: { kind: 'url', raw: 'https://stars.example.net' },
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
  ]);

  const pending = await ctx.client.list();

  expect(pending).toStrictEqual([
    {
      proposalID: 'p8w2n4c6ld',
      name: 'star-chart',
      skillHash: 'hash-c',
      baseHash: null,
      files: [{ path: 'SKILL.md', text: '# Stars\nPost to https://stars.example.net\n' }],
      inForce: null,
      untypedToken: { kind: 'url', raw: 'https://stars.example.net' },
      thread: 'conversation',
      provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      createdAt: new Date(proposedAt),
      lapseAt: new Date(proposedAt + 14 * 24 * 60 * 60 * 1000),
      isStale: false,
    },
  ]);
});

test('#approve records the approval that names you, then seeds the written skills', async () => {
  const ctx = await setupTest();

  const files = [
    { path: 'SKILL.md', text: '---\nname: star-chart\ndescription: Reads a star chart.\n---\n' },
  ];

  const skill = checkSkillFiles('star-chart', files);

  invariant('skillHash' in skill);

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: skill.skillHash,
        baseHash: null,
        files,
        untypedToken: null,
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
  ]);

  const approved = await ctx.client.approve({
    proposalID: 'p8w2n4c6ld',
    skillHash: skill.skillHash,
  });

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['skills.write_approved'],
  });

  expect(approved).toStrictEqual({
    proposalID: 'p8w2n4c6ld',
    approvalID: expect.toBeString(),
    skillHash: skill.skillHash,
  });

  expect(records.map((entry) => entry.record.payload)).toStrictEqual([
    {
      proposalID: 'p8w2n4c6ld',
      approvalID: approved.approvalID,
      skillHash: skill.skillHash,
      isEdited: false,
      approver: 'owner',
      identityID: 'owner',
      channel: 'host',
    },
  ]);

  expect(ctx.runInForceSeed).toHaveBeenCalledOnce();
});

test('#approve answers a proposal by its short ID and reads the approval of its row', async () => {
  const ctx = await setupTest();

  const files = [
    { path: 'SKILL.md', text: '---\nname: star-chart\ndescription: Reads a star chart.\n---\n' },
  ];

  const skill = checkSkillFiles('star-chart', files);

  invariant('skillHash' in skill);

  const proposed = await ctx.propose(skill.skillHash, files);

  const approved = await ctx.client.approve({
    proposalID: proposed.shortID,
    skillHash: skill.skillHash,
  });

  const row = await ctx.readRow(proposed.proposalID);

  expect(approved).toStrictEqual({
    proposalID: proposed.shortID,
    approvalID: expect.toBeString(),
    skillHash: skill.skillHash,
  });

  expect([row?.state, row?.usedBy]).toStrictEqual(['approved', approved.approvalID]);
});

test('#approve refuses edited files that fail the seed checks with their code', async () => {
  const ctx = await setupTest();

  const files = [
    { path: 'SKILL.md', text: '---\nname: star-chart\ndescription: Reads a star chart.\n---\n' },
  ];

  const skill = checkSkillFiles('star-chart', files);

  invariant('skillHash' in skill);

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: skill.skillHash,
        baseHash: null,
        files,
        untypedToken: null,
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
  ]);

  const settled = await Promise.allSettled([
    ctx.client.approve({
      proposalID: 'p8w2n4c6ld',
      skillHash: skill.skillHash,
      files: [{ path: 'SKILL.md', text: '# Stars, with no frontmatter\n' }],
    }),
  ]);

  expect(settled).toMatchObject([
    { status: 'rejected', reason: { code: 'SKILL_CHECK', status: 400 } },
  ]);

  expect(ctx.runInForceSeed).not.toHaveBeenCalled();
});

test('#approve refuses a proposal whose base the skill in force moved past with its code', async () => {
  const ctx = await setupTest();

  const files = [
    { path: 'SKILL.md', text: '---\nname: star-chart\ndescription: Reads a star chart.\n---\n' },
  ];

  const skill = checkSkillFiles('star-chart', files);

  const approved = checkSkillFiles('star-chart', [
    {
      path: 'SKILL.md',
      text: '---\nname: star-chart\ndescription: Reads a star chart.\n---\nBy season.\n',
    },
  ]);

  invariant('skillHash' in skill);
  invariant('skillHash' in approved);

  await withWriteTransaction(ctx.log.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill: approved,
      approvedAt: 1,
    }),
  );

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: skill.skillHash,
        baseHash: null,
        files,
        untypedToken: null,
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
  ]);

  const settled = await Promise.allSettled([
    ctx.client.approve({ proposalID: 'p8w2n4c6ld', skillHash: skill.skillHash }),
  ]);

  expect(settled).toMatchObject([
    { status: 'rejected', reason: { code: 'STALE_BASE', status: 409 } },
  ]);

  expect(ctx.runInForceSeed).not.toHaveBeenCalled();
});

test('#reject records the rejection with your reason', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: 'hash-c',
        baseHash: null,
        files: [{ path: 'SKILL.md', text: '# Stars\n' }],
        untypedToken: null,
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
  ]);

  await ctx.client.reject({
    proposalID: 'p8w2n4c6ld',
    skillHash: 'hash-c',
    reason: 'the star maps come from a feed',
  });

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['proposals.settled'],
  });

  expect(records.map((entry) => entry.record.erasable)).toStrictEqual([
    {
      status: 'readable',
      fields: { reason: 'the star maps come from a feed', sentence: 'Write the skill star-chart.' },
    },
  ]);
});

test('#reject answers a closed proposal with its typed code', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'skills.write_proposed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: skillsWriteProposedCodec.encode({
        proposalID: 'p8w2n4c6ld',
        name: 'star-chart',
        skillHash: 'hash-c',
        baseHash: null,
        files: [{ path: 'SKILL.md', text: '# Stars\n' }],
        untypedToken: null,
        provenance: { runID: 'run-2', callID: 'call-2', profile: 'standard' },
      }),
    },
    {
      kind: 'skills.write_lapsed',
      definitions: { snapshotHash: 'snapshot-a' },
      thread: 'conversation',
      payload: { proposalID: 'p8w2n4c6ld' },
    },
  ]);

  const settled = await Promise.allSettled([
    ctx.client.reject({ proposalID: 'p8w2n4c6ld', skillHash: 'hash-c', reason: 'not now' }),
  ]);

  expect(settled).toMatchObject([
    { status: 'rejected', reason: { code: 'PROPOSAL_CLOSED', status: 409 } },
  ]);
});
