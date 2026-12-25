import type { Actor, PolicyInput, Ruling } from '@heynixie/kernel';
import { buildSubjectsService, startTestHost } from '@heynixie/kernel/test-utils';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openInputSchema } from '../schema/constants.ts';
import { skills } from '../skills.ts';
import type { SkillToInclude, ThreadSkills } from '../types.ts';

export interface SkillsHostOptions {
  // The threads with a list of their own, by ID. Every other thread has all the skills that are on.
  readonly lists?: Readonly<Record<string, ThreadSkills>>;

  // The operations that ask you when the assistant calls them. Left out, none does.
  readonly asks?: readonly string[];
  readonly included?: readonly SkillToInclude[];
}

const ASSISTANT = { id: 'assistant', label: 'Assistant' } as const;

// Skills on the real kernel, with you and the assistant.
export async function startSkillsHost(options: SkillsHostOptions = {}) {
  const lists = new Map(Object.entries(options.lists ?? {}));

  const build = () =>
    skills({
      isOwner: (actor: Pick<Actor, 'id'>) => actor.id === 'owner',
      readListed: (_wired, threadID) => {
        const listed = lists.has(threadID) ? (lists.get(threadID) ?? null) : 'all';

        return Promise.resolve(listed);
      },
      renderOutsideText: (text) => text,
      ...(options.included === undefined ? {} : { included: options.included }),
    });

  let skilling = build();

  const testHost = await startTestHost({
    features: [skilling.feature],
    services: [buildSubjectsService('threads', ['thread'])],
    actors: [{ id: 'owner', label: 'Owner' }, ASSISTANT],
    policy: (_wired: unknown, input: PolicyInput): Promise<Ruling> => {
      const isAsked =
        input.actor.id === ASSISTANT.id &&
        input.check.kind === 'new' &&
        (options.asks ?? []).includes(input.operation);

      const kind = isAsked ? 'ask' : 'allow';

      return Promise.resolve({ kind, reason: { text: 'a rule of the test', credits: [] } });
    },
  });

  let running = testHost;
  const you = () => running.capability();

  // The assistant at work on a thread.
  const assistantIn = (threadID: string) =>
    running.host.capability(
      ASSISTANT,
      ['skills.read', 'skills.write', 'skills.edit', 'skills.retire', 'skills.restore'],
      { cause: [{ type: 'threads.thread', id: threadID }] },
    );

  const listSkills = async () => {
    const listed = await you().act('skills.list', {});

    invariant(listed.kind === 'done', 'the skills were listed');

    return listed.value.skills;
  };

  const readNotices = async () => {
    const read = await you().act('skills.notices', {});

    invariant(read.kind === 'done', 'the notices were read');

    return read.value;
  };

  const readOpenCard = async () => {
    const read = await you().act('kernel.questions', { state: 'open' });

    invariant(read.kind === 'done', 'the questions were read');

    const [question] = read.value;

    invariant(question?.description.kind === 'drawn', 'a card is open');

    return { question, description: question.description };
  };

  return {
    you,
    assistantIn,
    get testHost() {
      return running;
    },
    get skilling() {
      return skilling;
    },
    listSkills,
    readNotices,
    readOpenCard,
    open: (skillID: string, version?: number) =>
      you().act(
        'skills.open',
        openInputSchema.parse({ skillID, ...(version === undefined ? {} : { version }) }),
      ),

    // Writes a skill whose SKILL.md holds the words, over the version that the writer replaces when there
    // is one. by is you, or the thread that the assistant works on.
    writeWords: async (by: string, name: string, words: string) => {
      const listed = await listSkills();

      const current = listed.find(
        (skill) =>
          skill.name === name &&
          (by === 'you'
            ? skill.layer === 'yours' && skill.state !== 'retired'
            : skill.state === 'in-force'),
      );

      const input = {
        name,
        ...(current === undefined ? {} : { version: current.version }),
        files: [
          {
            path: 'SKILL.md',
            text: `---\nname: ${name}\ndescription: About ${name}.\n---\n${words}\n`,
          },
        ],
      };

      return by === 'you'
        ? you().act('skills.write', input)
        : assistantIn(by).act('skills.write', input);
    },

    // The instructions that you or a thread read under a name, or the kind of the miss.
    readWords: async (by: string, name: string) => {
      const read =
        by === 'you'
          ? await you().act('skills.read', { name })
          : await assistantIn(by).act('skills.read', { name });

      invariant(read.kind === 'done', 'the skill was read');

      return read.value.kind === 'skill' ? read.value.text : read.value.kind;
    },

    // Answers the open card, with changes to its boxes by their path in the input.
    approve: async (edits: Readonly<Record<string, string>> = {}) => {
      const card = await readOpenCard();

      return you().act('kernel.answer', {
        questionID: card.question.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
        ...(isRecord(edits) && Object.keys(edits).length > 0
          ? {
              edits: Object.entries(edits).map(([path, value]) => ({
                path: path.split('.').map((part) => (/^\d+$/u.test(part) ? Number(part) : part)),
                value,
              })),
            }
          : {}),
      });
    },
    restart: async () => {
      skilling = build();

      running = await running.restart([skilling.feature]);
    },
  };
}
