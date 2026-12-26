import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { StoryNixie } from './types.ts';

const openQuestion = z.object({
  id: z.string(),
  actionID: z.string(),
  shortID: z.string(),
  description: z.object({ version: z.string(), value: z.json() }),
});

export type OpenQuestion = z.infer<typeof openQuestion>;

// The open question whose words hold the text. Throws when none does.
export async function readStoryQuestion(
  nixie: Pick<StoryNixie, 'act'>,
  text: string,
): Promise<OpenQuestion> {
  const listed = await nixie.act('kernel.questions', { state: 'open' });

  const question = z
    .array(openQuestion)
    .parse(listed)
    .find((open) => JSON.stringify(open.description.value).includes(text));

  invariant(question, () => `no open question says: ${text}`);

  return question;
}
