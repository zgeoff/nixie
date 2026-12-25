import { WringerError } from '@wringer/core';
import { $ } from 'bun';
import { z } from 'zod';

const pullRequestSchema = z.object({
  number: z.int().positive(),
  url: z.url(),
});

export interface PullRequest {
  readonly repo: string;
  readonly number: number;
}

// The open pull request of the branch this tree is on, from GitHub's CLI.
export async function readPullRequest(): Promise<PullRequest> {
  const viewed = await $`gh pr view --json number,url`.quiet().nothrow();

  if (viewed.exitCode !== 0) {
    throw new WringerError('environment', {
      message: `gh found no open pull request for this branch: ${viewed.stderr.toString().trim()}`,
      hint: 'Push the branch and open its pull request; the preview service builds a preview for it.',
    });
  }

  const pullRequest = pullRequestSchema.parse(viewed.json());

  const repo = new URL(pullRequest.url).pathname.split('/').slice(1, 3).join('/');

  return {
    repo,
    number: pullRequest.number,
  };
}
