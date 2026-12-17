import type { Issue } from '@heynixie/kernel';
import { MAX_BODY_LENGTH, MAX_TAGS, MAX_TAG_LENGTH, MAX_TITLE_LENGTH } from '../../constants.ts';

export interface ContentFields {
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly tags?: readonly string[] | undefined;
}

// Checks whichever of title, body and tags the input holds, with the words today's notebook gives.
// Tags count once each after trimming and lowercasing, as the notebook keeps them.
export function collectContentIssues(fields: ContentFields): Issue[] {
  const issues: Issue[] = [];

  if (fields.title !== undefined && fields.title.trim() === '') {
    issues.push({ path: ['title'], message: 'set title to a few words that name the note' });
  }

  if (fields.title !== undefined && fields.title.length > MAX_TITLE_LENGTH) {
    issues.push({
      path: ['title'],
      message: `shorten title to at most ${MAX_TITLE_LENGTH} characters`,
    });
  }

  if (fields.body !== undefined && fields.body.length > MAX_BODY_LENGTH) {
    issues.push({
      path: ['body'],
      message: `shorten body to at most ${MAX_BODY_LENGTH} characters`,
    });
  }

  const tags = fields.tags ?? [];

  if (tags.some((tag) => tag.trim() === '' || tag.length > MAX_TAG_LENGTH)) {
    issues.push({
      path: ['tags'],
      message: `make each tag a word of 1 to ${MAX_TAG_LENGTH} characters`,
    });
  }

  if (new Set(tags.map((tag) => tag.trim().toLowerCase())).size > MAX_TAGS) {
    issues.push({ path: ['tags'], message: `give at most ${MAX_TAGS} tags` });
  }

  return issues;
}
