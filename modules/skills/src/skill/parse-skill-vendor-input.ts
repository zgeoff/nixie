import type { JSONObject } from '@heynixie/log/records';
import type { SkillSourceRequest } from './skill-source';

export type SkillVendorInput =
  | { readonly status: 'ok'; readonly source: SkillSourceRequest }
  | { readonly status: 'refused'; readonly reason: string };

export function parseSkillVendorInput(
  input: JSONObject,
  refuseRepository: (repository: string) => string | null,
): SkillVendorInput {
  const repository = input['repository'];
  const path = input['path'];
  const commit = input['commit'];

  if (typeof repository !== 'string' || typeof path !== 'string' || typeof commit !== 'string') {
    return buildRefusal('give the repository, the path and the commit, each as a string');
  }

  const repositoryReason = refuseRepository(repository);

  if (repositoryReason !== null) {
    return buildRefusal(repositoryReason);
  }

  const folder = parseFolderPath(path);

  if (folder === null) {
    return buildRefusal(
      `${path} is not a folder path inside the repository; give the skill's folder, such as skills/pdf-forms, with no . or .. parts`,
    );
  }

  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(commit)) {
    return buildRefusal(
      `${commit} is not a full commit SHA. Give all 40 lowercase hex characters of the commit, never a branch, a tag or a short SHA, because only a full SHA pins a version that cannot move.`,
    );
  }

  return {
    status: 'ok',
    source: {
      repository: repository.trim(),
      path: folder,
      commit,
    },
  };
}

function buildRefusal(reason: string): SkillVendorInput {
  return { status: 'refused', reason };
}

function parseFolderPath(text: string): string | null {
  const trimmed = text.trim().replaceAll(/^\/+|\/+$/gu, '');
  const parts = trimmed.split('/');

  // The pull request quotes the path in a code span, so a backtick or a line break would end it.
  const isPlain =
    trimmed !== '' &&
    trimmed.length <= 300 &&
    !/[`\p{Cc}]/u.test(trimmed) &&
    parts.every((part) => part !== '' && part !== '.' && part !== '..' && !part.includes('\\'));

  return isPlain ? trimmed : null;
}
