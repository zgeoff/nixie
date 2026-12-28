import type { WriteTx } from '@heynixie/kernel';
import type { Delivered, SendingAction } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { writeCutIn } from '../chat/operations/write-cut-in.ts';
import { isPastedPlaced } from '../chat/schema/is-pasted-placed.ts';
import type { PastedSpans } from '../chat/schema/pasted-spans-schema.ts';
import type { ChatScope } from '../chat/types.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import type { ThreadParts } from './types.ts';

interface PostWords {
  readonly message: string;
  readonly files?: readonly string[] | undefined;
  readonly pasted?: PastedSpans | undefined;
  readonly zone?: string | undefined;
  readonly writtenAtMs?: number | undefined;
}

export interface Post {
  readonly inboxID: string;

  // The thread the post was written in, which may not be the inbox's own.
  readonly threadID: string;
  readonly action: SendingAction;

  // The agent's inbox that wrote it and that inbox's thread, or null for the user.
  readonly sender: { readonly inboxID: string; readonly threadID: string } | null;
  readonly words: PostWords;
}

// Delivers one post to one inbox. A repeat of the action delivers nothing new, and answers the
// first message.
export function writePostDelivered(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  post: Post,
): Promise<Delivered> {
  const words = post.words;
  const fileIDs = words.files === undefined || words.files.length === 0 ? null : [...words.files];

  return match(post.sender)
    .returnType<Promise<Delivered>>()
    .with(null, () => writeUserPost(tx, parts, post, fileIDs))
    .otherwise((sender) => writeAgentPost(tx, parts, { ...post, sender }, fileIDs));
}

async function writeUserPost(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  post: Post,
  fileIDs: string[] | null,
): Promise<Delivered> {
  const words = post.words;
  const pasted = words.pasted ?? [];

  const session = await parts.options.readDeviceName?.(tx.wired, post.action.cause);

  const delivered = await parts.messages.deliver(tx.wired, post.inboxID, 'posted', {
    key: post.action.id,
    value: {
      text: words.message,
      ...(pasted.length > 0 && isPastedPlaced(words.message, pasted)
        ? { pasted: [...pasted] }
        : {}),
      ...(fileIDs === null ? {} : { fileIDs }),
      ...(session === undefined || session === null ? {} : { session }),
      ...(words.zone === undefined ? {} : { zone: words.zone }),
      ...(words.writtenAtMs === undefined ? {} : { writtenAtMs: words.writtenAtMs }),
    },
    wake: true,
    from: { action: post.action },
  });

  if (delivered.kind === 'accepted') {
    await writeCutIn(
      tx.wired,
      {
        threadID: post.inboxID,
        interrupt: async (wired) => {
          await parts.chat.interrupt(wired, post.inboxID);
        },
      },
      parts.options,
    );
  }

  return delivered;
}

// A post that an agent's inbox wrote.
type AgentPost = Post & { readonly sender: NonNullable<Post['sender']> };

async function writeAgentPost(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  post: AgentPost,
  fileIDs: string[] | null,
): Promise<Delivered> {
  const recipient = await readInboxRow(tx, post.inboxID);

  // Blind work is told of no other thread, so what reaches it names only the one it was written in.
  const fromThreadID = recipient?.is_blind === 1 ? post.threadID : post.sender.threadID;

  return parts.messages.deliver(tx.wired, post.inboxID, 'sent', {
    key: post.action.id,
    value: {
      text: post.words.message,
      ...(fileIDs === null ? {} : { fileIDs }),
      threadID: post.threadID,
      fromThreadID,
    },
    wake: true,
    from: { thread: post.sender.inboxID },
  });
}
