import type { ActionOrigin, WiredRead } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { CodeRunFileInput } from '../inputs/code-run-input.ts';
import type { CodeInputPorts, CodeText } from '../types.ts';

export type OwnedText =
  | { readonly kind: 'read'; readonly text: string }
  | { readonly kind: 'refused'; readonly message: string };

interface OwnedTextTx {
  readonly wired: WiredRead;
  readonly action: ActionOrigin;
}

// The text of a note or a page, or why there is none, through the port of the feature that owns it,
// which decides whether the action may read it.
export async function readOwnedText(
  ports: CodeInputPorts,
  tx: OwnedTextTx,
  entry: CodeRunFileInput,
): Promise<OwnedText> {
  if (entry.noteID !== undefined) {
    invariant(ports.notes !== undefined, 'the input names a note only with a port for it');

    const note = await ports.notes.read(tx.wired, tx.action, entry.noteID);

    return toOwnedText(note, {
      notAllowed: `You may not read notes, so ${entry.path} can't be one. Leave it out.`,
      missing: `No note you can read has the ID given for ${entry.path}. It may have been forgotten.`,
    });
  }

  invariant(
    ports.pages !== undefined && entry.pageID !== undefined,
    'an input that is no note names a page, and only with a port for it',
  );

  const page = await ports.pages.read(tx.wired, tx.action, entry.pageID);

  return toOwnedText(page, {
    notAllowed: `You may not read web pages, so ${entry.path} can't be one. Leave it out.`,
    missing: `No page stored for you has the ID given for ${entry.path}. Fetch the page again.`,
  });
}

interface OwnedTextRefusals {
  readonly notAllowed: string;
  readonly missing: string;
}

function toOwnedText(
  read: CodeText | 'not-allowed' | null,
  refusals: OwnedTextRefusals,
): OwnedText {
  if (read === 'not-allowed') {
    return { kind: 'refused', message: refusals.notAllowed };
  }

  return read === null
    ? { kind: 'refused', message: refusals.missing }
    : { kind: 'read', text: read.text };
}
