import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  checkSkillFiles,
  createPathSource,
  readDefinitionsInForce,
  readDefinitionsSkills,
  runInForceSeed,
  runSeed,
  writeWrittenSkill,
} from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { ORPCError } from '@orpc/client';
import { createRouterClient } from '@orpc/server';
import invariant from 'tiny-invariant';
import { createDeviceSession } from '../test-utils/create-device-session';
import { startTestAPI } from '../test-utils/start-test-api';
import { createWrittenSkillProcedures } from './create-written-skill-procedures';

async function setupTest() {
  const api = await startTestAPI();
  const laptop = await createDeviceSession(api.context, 'laptop');

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'skills'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const log = api.context.log;

  const runWrittenSeed = async () => {
    await runInForceSeed({ log, buildPolicy: () => ({ rules: [], tools: [] }) });
  };

  const procedures = createWrittenSkillProcedures({
    ...api.context,
    runInForceSeed: runWrittenSeed,
  });

  return {
    root,
    client: createRouterClient(procedures, {
      context: { sessionToken: laptop.token, tokenSource: 'bearer' },
    }),
    runRepoSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
    writeSkill: async (approvalID: string, files: readonly { path: string; text: string }[]) => {
      const skill = checkSkillFiles('tide-tables', files);

      invariant('skillHash' in skill);

      await withWriteTransaction(api.writer, (tx) =>
        writeWrittenSkill(tx, { approvalID, proposalID: 'k3vq8m2xpa', skill, approvedAt: 1 }),
      );

      await runWrittenSeed();

      return skill.skillHash;
    },
    readSkillsInForce: async () => {
      const inForce = await readDefinitionsInForce(api.writer.db);

      invariant(inForce);

      const definitions = await readDefinitionsSkills(api.writer.db, inForce.snapshotHash);

      return definitions.skills.map((skill) => ({ name: skill.name, origin: skill.origin }));
    },
    readRefusalCode: async (call: Promise<unknown>) => {
      const refusal = await call
        .then(() => null)
        .catch((error: unknown) => (error instanceof ORPCError ? error : null));

      const code: unknown = refusal?.code ?? null;

      return code;
    },
  };
}

test('#readSkillChange shows each file that the written skill changed from the repo version', async () => {
  const ctx = await setupTest();

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), text);

  await ctx.runRepoSeed();

  await ctx.writeSkill('5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31', [
    { path: 'SKILL.md', text: `${text}By port.\n` },
  ]);

  const change = await ctx.client.readSkillChange({
    approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
  });

  expect(change).toStrictEqual({
    name: 'tide-tables',
    isInForce: true,
    isInRepo: true,
    files: [{ path: 'SKILL.md', before: text, after: `${text}By port.\n` }],
  });
});

test('#undoSkill puts the repo version of the skill back in force', async () => {
  const ctx = await setupTest();

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n';

  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });
  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), text);

  await ctx.runRepoSeed();

  await ctx.writeSkill('5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31', [
    { path: 'SKILL.md', text: `${text}By port.\n` },
  ]);

  await ctx.client.undoSkill({ approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31' });

  const skills = await ctx.readSkillsInForce();

  expect(skills).toStrictEqual([{ name: 'tide-tables', origin: 'definitions' }]);
});

test('#undoSkill takes a new skill the repo lacks out of force', async () => {
  const ctx = await setupTest();

  await ctx.runRepoSeed();

  await ctx.writeSkill('9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  await ctx.client.undoSkill({ approvalID: '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74' });

  const skills = await ctx.readSkillsInForce();

  expect(skills).toStrictEqual([]);
});

test('#undoSkill refuses a written skill that is no longer in force', async () => {
  const ctx = await setupTest();

  await ctx.runRepoSeed();

  await ctx.writeSkill('9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74', [
    { path: 'SKILL.md', text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n' },
  ]);

  await ctx.client.undoSkill({ approvalID: '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74' });

  const code = await ctx.readRefusalCode(
    ctx.client.undoSkill({ approvalID: '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74' }),
  );

  expect(code).toBe('NOT_IN_FORCE');
});

test('#readSkillChange refuses an approval that wrote no skill', async () => {
  const ctx = await setupTest();

  const code = await ctx.readRefusalCode(
    ctx.client.readSkillChange({ approvalID: '0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f' }),
  );

  expect(code).toBe('NOT_FOUND');
});
