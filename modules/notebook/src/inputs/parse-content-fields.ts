import type { Parsed } from '@heynixie/core';
import { MAX_BODY_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, MAX_TITLE_LENGTH } from '../constants.ts';

export interface ContentFields {
  readonly title?: string;
  readonly body?: string;
  readonly tags?: readonly string[];
  readonly isPrivate?: boolean;
}

// Checks whichever of title, body, tags and isPrivate the input holds. Tags come back trimmed,
// lowercased and without repeats, so find can match them exactly.
export function parseContentFields(input: object): Parsed<ContentFields> {
  const fields: { title?: string; body?: string; tags?: readonly string[]; isPrivate?: boolean } =
    {};

  if ('title' in input) {
    if (typeof input.title !== 'string' || input.title.trim() === '') {
      return { kind: 'invalid', issue: 'set title to a few words that name the note' };
    }

    if (input.title.length > MAX_TITLE_LENGTH) {
      return { kind: 'invalid', issue: `shorten title to at most ${MAX_TITLE_LENGTH} characters` };
    }

    fields.title = input.title.trim();
  }

  if ('body' in input) {
    if (typeof input.body !== 'string') {
      return { kind: 'invalid', issue: 'set body to the text of the note' };
    }

    if (input.body.length > MAX_BODY_LENGTH) {
      return { kind: 'invalid', issue: `shorten body to at most ${MAX_BODY_LENGTH} characters` };
    }

    fields.body = input.body;
  }

  if ('tags' in input) {
    const tags = parseTags(input.tags);

    if (tags.kind === 'invalid') {
      return tags;
    }

    fields.tags = tags.input;
  }

  if ('isPrivate' in input) {
    if (typeof input.isPrivate !== 'boolean') {
      return { kind: 'invalid', issue: 'set isPrivate to true or false' };
    }

    fields.isPrivate = input.isPrivate;
  }

  return { kind: 'valid', input: fields };
}

function parseTags(value: unknown): Parsed<readonly string[]> {
  if (!Array.isArray(value)) {
    return { kind: 'invalid', issue: 'set tags to a list of words' };
  }

  const tags: string[] = [];

  for (const tag of value) {
    if (typeof tag !== 'string' || tag.trim() === '' || tag.length > MAX_TAG_LENGTH) {
      return {
        kind: 'invalid',
        issue: `make each tag a word of 1 to ${MAX_TAG_LENGTH} characters`,
      };
    }

    const normal = tag.trim().toLowerCase();

    if (!tags.includes(normal)) {
      tags.push(normal);
    }
  }

  if (tags.length > MAX_TAGS) {
    return { kind: 'invalid', issue: `give at most ${MAX_TAGS} tags` };
  }

  return { kind: 'valid', input: tags };
}
