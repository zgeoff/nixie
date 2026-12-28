import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_STORY } from './agent-story.ts';
import { writeStory } from './write-story.ts';

// The first story in a process builds what later ones reuse: its test grew 290 MiB on CI, past the
// unit lane's 200 MiB limit, and 8 MiB when it ran later. Loading this module writes the agent part,
// which runs the most kinds of turn, so a test that measures each part pays that before it starts.
const folder = await mkdtemp(join(tmpdir(), 'nixie-story-warm-'));

try {
  await writeStory(join(folder, 'story'), AGENT_STORY, new Map());
} finally {
  await rm(folder, { recursive: true, force: true });
}

// The story parts, once the process has written one.
export { STORY_PARTS as WARM_STORY_PARTS } from './story-parts.ts';
