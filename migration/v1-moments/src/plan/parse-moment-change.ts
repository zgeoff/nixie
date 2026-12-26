import { match } from 'ts-pattern';
import { z } from 'zod';
import type { V1Content, V1ThreadRecord } from '../types.ts';

const sequence = z.int().positive();
const edges = { firstSequence: sequence, lastSequence: sequence };
const kept = z.object({ ...edges, keptBy: z.enum(['owner', 'model']) });

const change = z.discriminatedUnion('kind', [
  z.object({ ...edges, kind: z.literal('edges') }),
  z.object({ kind: z.literal(['title', 'note']) }),
  z.object({ kind: z.literal('reflection'), reflectionID: z.string(), model: z.string() }),
  z.object({ kind: z.literal('reflection_removed'), reflectionID: z.string() }),
]);

const edited = z.object({ editedBy: z.enum(['owner', 'model']), change });
const retired = z.object({ isRetired: z.boolean() });

// One change of a v1 moment. lost stands for one whose words went with their key.
export type MomentChange =
  | {
      readonly kind: 'kept';
      readonly firstSequence: number;
      readonly lastSequence: number;
      readonly title: string;
      readonly isByUser: boolean;
    }
  | { readonly kind: 'edges'; readonly firstSequence: number; readonly lastSequence: number }
  | { readonly kind: 'title'; readonly title: string; readonly isByUser: boolean }
  | { readonly kind: 'note'; readonly text: string }
  | {
      readonly kind: 'reflection';
      readonly reflectionID: string;
      readonly model: string;
      readonly text: string;
    }
  | { readonly kind: 'reflection_removed'; readonly reflectionID: string }
  | { readonly kind: 'retired'; readonly isRetired: boolean }
  | { readonly kind: 'linked' }
  | { readonly kind: 'lost' };

// null for a record of another shape than v1 wrote.
export function parseMomentChange(record: V1ThreadRecord): MomentChange | null {
  const content = record.content;

  return match(record.kind)
    .returnType<MomentChange | null>()
    .with('moment_kept', () => {
      const parsed = kept.safeParse(record.payload).data;

      return parsed === undefined
        ? null
        : withWords(content, 'title', (title) => ({
            kind: 'kept',
            firstSequence: parsed.firstSequence,
            lastSequence: parsed.lastSequence,
            title,
            isByUser: parsed.keptBy === 'owner',
          }));
    })
    .with('moment_edited', () => {
      const parsed = edited.safeParse(record.payload).data;

      return parsed === undefined ? null : toEdit(parsed, content);
    })
    .with('moment_retired', () => {
      const parsed = retired.safeParse(record.payload).data;

      return parsed === undefined ? null : { kind: 'retired', isRetired: parsed.isRetired };
    })
    .with('moment_linked', () => ({ kind: 'linked' }))
    .otherwise(() => null);
}

// The check opens no record, so it plans with no words.
function withWords(
  content: V1Content,
  name: string,
  buildChange: (words: string) => MomentChange,
): MomentChange | null {
  return match(content)
    .with({ kind: 'unread' }, () => buildChange(''))
    .with({ kind: 'gone' }, (): MomentChange => ({ kind: 'lost' }))
    .with({ kind: 'open' }, (opened) => {
      const words = opened.fields[name];

      return typeof words === 'string' ? buildChange(words) : null;
    })
    .exhaustive();
}

function toEdit(parsed: z.infer<typeof edited>, content: V1Content): MomentChange | null {
  return match(parsed.change)
    .returnType<MomentChange | null>()
    .with({ kind: 'edges' }, { kind: 'reflection_removed' }, (moved) => moved)
    .with({ kind: 'title' }, () =>
      withWords(content, 'title', (title) => ({
        kind: 'title',
        title,
        isByUser: parsed.editedBy === 'owner',
      })),
    )
    .with({ kind: 'note' }, () => withWords(content, 'note', (text) => ({ kind: 'note', text })))
    .with({ kind: 'reflection' }, (written) =>
      withWords(content, 'reflection', (text) => ({
        kind: 'reflection',
        reflectionID: written.reflectionID,
        model: written.model,
        text,
      })),
    )
    .exhaustive();
}
