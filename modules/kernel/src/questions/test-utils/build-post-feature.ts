import { z } from 'zod';
import { done } from '../../authoring/done.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type { Answer, PolicyInput, Ruling } from '../../types.ts';

interface PostTables {
  readonly post_rows: { id: string };
}

// A feature that sends letters and pins pictures: each letter in words and as HTML, on headed paper
// that can change, and with pictures that can be forgotten.
export function buildPostFeature(post: (letter: unknown) => Promise<string>) {
  const kit = defineFeature<PostTables>()({
    name: 'post',
    subjects: {
      paper: { shortIDPrefix: 'p' },
      picture: { shortIDPrefix: 'i' },
      letter: { shortIDPrefix: 'l' },
    },
    migrations: [
      {
        name: 'create-rows',
        up: (db) => db.schema.createTable('post_rows').addColumn('id', 'text').execute(),
      },
    ],
  });

  const rows = kit.projection({
    name: 'rows',
    version: '1',
    kinds: ['post.paper-changed', 'post.picture-kept', 'post.letter-sent'],
    reset: async (db) => {
      await db.deleteFrom('post_rows').execute();
    },
    apply: async (db, event) => {
      await db.insertInto('post_rows').values({ id: event.subject.id }).execute();
    },
    forget: () => Promise.resolve(),
  });

  const letter = z.object({
    to: z.string(),
    text: z.string().min(1),
    html: z.string().optional(),
    paper: z.string(),
    picture: z.string().optional(),
  });

  const mail = kit.operation({
    description: 'Sends a letter.',
    input: letter,
    content: ['text', 'html'],
    output: z.object({ letter: z.string() }),
    check: (input) =>
      input.text.includes('???')
        ? { kind: 'invalid', path: ['text'], message: 'finish the letter first' }
        : undefined,
    impact: (input) => ({
      changesData: true,
      undoable: false,
      destinations: [{ kind: 'address', id: input.to }],
      widensAccess: false,
      uses: [{ type: 'post.paper', id: input.paper }],
    }),
    describe: (input) => ({
      sentence: `Send a letter to ${input.to}`,
      approveLabel: 'Send letter',
      fields: [
        {
          label: 'Text',
          value: input.text,
          edit: { path: ['text'], kind: 'text', clears: [['html']] },
        },
        ...(input.html === undefined ? [] : [{ label: 'As it will look', html: input.html }]),
        ...(input.picture === undefined
          ? []
          : [
              {
                label: 'Picture',
                file: { type: 'post.picture', id: input.picture },
                point: { x: 0.5, y: 0.25 },
              },
            ]),
      ],
    }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: letter,
      retry: { kind: 'never' },
      attempt: (intent) => post(intent),
      record: async (tx, _intent, outcome) => {
        if (outcome.kind !== 'done') {
          return;
        }

        const sent = tx.newSubject('post.letter');

        await tx.append({ kind: 'post.letter-sent', subject: sent });

        return done({ letter: sent.id });
      },
    },
  });

  // Keeps a picture, for a card to show.
  const keep = kit.operation({
    description: 'Keeps a picture.',
    input: z.object({}),
    output: z.object({ picture: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Keep a picture', fields: [] }),
    apply: async (tx) => {
      const picture = tx.newSubject('post.picture');

      await tx.append({
        kind: 'post.picture-kept',
        subject: picture,
        payload: { shows: 'a fern' },
      });

      return done({ picture: picture.id });
    },
  });

  // Changes one headed paper, so each letter that waits on it was drawn from the old one.
  const changePaper = kit.operation({
    description: 'Changes a headed paper.',
    input: z.object({ paper: z.string() }),
    output: z.object({ withdrawn: z.number() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Change the paper', fields: [] }),
    apply: async (tx, input) => {
      const paper = { type: 'post.paper', id: input.paper } as const;

      await tx.append({ kind: 'post.paper-changed', subject: paper });

      return done({ withdrawn: await tx.withdrawQuestions(paper) });
    },
  });

  return kit.feature({
    operations: { 'post.mail': mail, 'post.keep': keep, 'post.change-paper': changePaper },
    projections: [rows],
  });
}

export function buildThreadCause(id: string): SubjectRef {
  return { type: 'agent.thread', id };
}

export type GivenAnswer = Pick<Answer, 'choice' | 'note' | 'laterUntilMs' | 'edits'>;

// Asks before a letter, for a day, and allows everything else.
export function pickPostRuling(_wired: unknown, input: PolicyInput): Promise<Ruling> {
  const ruling: Ruling =
    input.operation === 'post.mail' && input.check.kind === 'new'
      ? {
          kind: 'ask',
          reason: { text: 'letters ask', credits: [] },
          expiresAtMs: input.atMs + 24 * 3_600_000,
        }
      : { kind: 'allow', reason: { text: 'allowed', credits: [] } };

  return Promise.resolve(ruling);
}
