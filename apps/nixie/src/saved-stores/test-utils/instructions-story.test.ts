import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Feature } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTRUCTIONS_STORY } from './instructions-story.ts';
import { readSavedStoreIssues } from './read-saved-store-issues.ts';
import { SKILLS_STORY } from './skills-story.ts';
import { writeSavedStore } from './write-saved-store.ts';
import { writeStory } from './write-story.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-renamed-body-test-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const storedBody = z.record(z.string(), z.json());

  return {
    folder,

    // A later release whose index in memory reads a field of the stored body by a new name alone, so
    // its reader finds nothing under the old one.
    renameInIndex:
      (name: string, field: string) =>
      (features: readonly Feature[]): readonly Feature[] =>
        features.map((feature) =>
          feature.name === name
            ? {
                ...feature,
                inMemory: feature.inMemory.map((index) => ({
                  ...index,
                  apply: (event) => {
                    const { [field]: _old, ...body } = storedBody.parse(event.data['body'] ?? {});

                    index.apply({ ...event, data: { ...event.data, body } });
                  },
                })),
              }
            : feature,
        ),
  };
}

test.each([
  { story: SKILLS_STORY, field: 'files', issue: /^skills\.list \{\}: the answer\.skills is /u },
  {
    story: INSTRUCTIONS_STORY,
    field: 'text',
    issue: /^instructions\.read \{"prompt":"persona"\}: the answer\.version is null, and was 2/u,
  },
])(
  'it reports a saved store of $story.feature whose index reads $field by a new name alone',
  async (row) => {
    const ctx = await setupTest();
    const written = await writeStory(join(ctx.folder, 'story'), row.story, new Map());

    await writeSavedStore(join(ctx.folder, '0001'), [written]);

    const issues = await readSavedStoreIssues(
      join(ctx.folder, '0001', written.name),
      ctx.renameInIndex(row.story.feature, row.field),
    );

    expect(issues).toContainEqual(expect.stringMatching(row.issue));
  },
);
