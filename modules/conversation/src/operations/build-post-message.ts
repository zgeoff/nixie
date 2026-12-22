import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { GiveFiles } from '@heynixie/files';
import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CONVERSATION_THREAD_ID, MESSAGE_SUBJECT_TYPE, POSTED_KIND } from '../constants.ts';
import type { ConversationKit, ConversationScope } from '../types.ts';

const TEXT_ISSUE = 'set text to the words of the message';
const KEY_ISSUE = 'set key to a string that names this one message, or leave it out';
const FILES_ISSUE = 'name each file once';

const ZONE_ISSUE =
  'set zone to a time zone name of 100 characters at most, such as Europe/Lisbon, or leave it out';

const postInput = z.object(
  {
    text: z
      .string({ error: TEXT_ISSUE })
      .refine((text) => text.trim() !== '', { error: TEXT_ISSUE }),

    // Names this one message for its author, such as a client's message ID, so a retry posts once.
    key: z.string({ error: KEY_ISSUE }).min(1, { error: KEY_ISSUE }).optional(),

    // Files the message holds, such as pictures the user just uploaded. Each counts against the
    // limit of its kind once, so it is named once.
    files: z
      .array(field.file())
      .refine((files) => new Set(files).size === files.length, { error: FILES_ISSUE })
      .optional(),

    // The time zone of the device the message was written on. A zone nixie doesn't know is stored as
    // it came, so whatever reads it checks it.
    zone: z
      .string({ error: ZONE_ISSUE })
      .max(100, { error: ZONE_ISSUE })
      .refine((zone) => zone.trim() !== '', { error: ZONE_ISSUE })
      .optional(),

    // When its writer sent the message, by the device's clock, which can be long before it arrives.
    writtenAtMs: field.time().optional(),
  },
  { error: TEXT_ISSUE },
);

// The first file that kept the message from posting: one the poster may not open, or one more of
// its kind than a message takes.
const postRefusal = z.object({
  kind: z.enum(['no-file', 'too-many-files']),
  fileID: z.string(),
});

// repeat is set only when the key was used before: same-text answers the first message, and
// other-text answers it too but means the caller reused the key for other words or other files,
// which posts nothing.
const postOutput = z.object({
  messageID: z.string(),
  repeat: z.enum(['same-text', 'other-text']).optional(),
});

type PostOutput = z.infer<typeof postOutput>;

// With a key, a repeat from the same actor posts nothing and answers the first message, even after
// a restart or a forget. The key is kept only as a keyed fingerprint. A message posts with all its
// files given to the conversation's thread, or not at all.
export function buildPostMessage(kit: ConversationKit, giveFiles: GiveFiles | null) {
  return kit.operation({
    description: 'Posts a message in the conversation.',
    input: postInput,
    output: postOutput,
    refusal: postRefusal,
    describeRefusal: (refusal) =>
      refusal.kind === 'no-file'
        ? 'The message holds a file you can no longer open. Post it without that file, or upload the file again.'
        : 'The message holds more files of one kind than a message takes.',
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Post a message in the conversation',
      fields: [
        { label: 'Message', value: input.text },
        ...(input.files ?? []).map((fileID) => ({
          label: 'File',
          file: { type: FILE_SUBJECT_TYPE, id: fileID },
        })),
      ],
      approveLabel: 'Post',
    }),
    apply: async (tx, input) => {
      const posting = {
        text: input.text,
        files: input.files ?? [],
        zone: input.zone,
        writtenAtMs: input.writtenAtMs,
      };

      if (input.key === undefined) {
        return writePosted(tx, giveFiles, posting, null);
      }

      const keyDigest = tx.fingerprint(input.key);

      const first = await readKeyedPost(tx, keyDigest);

      if (first === undefined) {
        return writePosted(tx, giveFiles, posting, keyDigest);
      }

      return done<PostOutput>({
        messageID: first.message_id,
        repeat: await readRepeat(tx, first.event_id, posting),
      });
    },
  });
}

type PostTx = ApplyTx<ConversationScope, NoIntent>;

interface Posting {
  readonly text: string;
  readonly files: readonly string[];
  readonly zone: string | undefined;
  readonly writtenAtMs: number | undefined;
}

// A refused give rolls the message back with the rest of the action.
async function writePosted(
  tx: PostTx,
  giveFiles: GiveFiles | null,
  posting: Posting,
  keyDigest: string | null,
) {
  const subject = tx.newSubject(MESSAGE_SUBJECT_TYPE);
  const [firstFile] = posting.files;

  if (firstFile !== undefined && giveFiles === null) {
    return refuse({ kind: 'no-file' as const, fileID: firstFile });
  }

  await tx.append({
    kind: POSTED_KIND,
    subject,
    payload: {
      text: posting.text,
      ...(posting.files.length === 0 ? {} : { files: [...posting.files] }),
      ...(posting.zone === undefined ? {} : { zone: posting.zone }),
      ...(posting.writtenAtMs === undefined ? {} : { writtenAtMs: posting.writtenAtMs }),
    },
    ...(keyDigest === null ? {} : { clear: { keyDigest } }),
  });

  const refused =
    giveFiles === null || posting.files.length === 0
      ? null
      : await giveFiles(tx.wired, {
          fileIDs: posting.files,
          threadID: CONVERSATION_THREAD_ID,
          message: subject,
          from: { kind: 'action', action: { actor: tx.action.actor, cause: tx.action.cause } },
        });

  return refused === null ? done<PostOutput>({ messageID: subject.id }) : refuse(refused);
}

function readKeyedPost(tx: PostTx, keyDigest: string) {
  return tx.db
    .selectFrom('conversation_posts')
    .innerJoin(
      'conversation_messages',
      'conversation_messages.message_id',
      'conversation_posts.message_id',
    )
    .select(['conversation_posts.message_id', 'conversation_messages.event_id'])
    .where('conversation_posts.actor_id', '=', tx.action.actor.id)
    .where('conversation_posts.key_digest', '=', keyDigest)
    .executeTakeFirst();
}

// A forgotten first message can't be compared, so its repeat counts as the same text. Other files
// with the same words make another message, so they count as other text. Another zone or written time
// makes no other message.
async function readRepeat(
  tx: PostTx,
  eventID: string,
  posting: Posting,
): Promise<'same-text' | 'other-text'> {
  const opened = await tx.readPayload(eventID);

  if (opened.kind !== 'present') {
    return 'same-text';
  }

  const files = opened.payload['files'] ?? [];
  const isSameFiles = JSON.stringify(files) === JSON.stringify(posting.files);

  return opened.payload['text'] === posting.text && isSameFiles ? 'same-text' : 'other-text';
}
