import { WringerError } from '@wringer/core';
import { $ } from 'bun';
import { z } from 'zod';

const pullRequestSchema = z.object({ number: z.int().positive(), url: z.url() });

export interface PullRequestComment {
  readonly author: string | null;
  readonly body: string;
}

export interface PullRequest {
  readonly repo: string;
  readonly number: number;
  readonly comments: readonly PullRequestComment[];
}

// The open pull request of the branch this tree is on, from GitHub's CLI. The comments come from
// the REST API, because `gh pr view` drops the `[bot]` that tells an app from a person of the same
// name.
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
    comments: await readComments(repo, pullRequest.number),
  };
}

// A deleted account leaves its comments with no user.
const commentSchema = z.object({
  body: z.string(),
  user: z.object({ login: z.string() }).nullable(),
});

// `gh api --slurp` prints a list of pages.
const commentPagesSchema = z.array(z.array(commentSchema));

async function readComments(repo: string, number: number): Promise<PullRequestComment[]> {
  const listed =
    await $`gh api --paginate --slurp repos/${repo}/issues/${number}/comments?per_page=100`
      .quiet()
      .nothrow();

  if (listed.exitCode !== 0) {
    throw new WringerError('environment', {
      message: `gh could not list the comments of pull request ${String(number)}: ${listed.stderr.toString().trim()}`,
      hint: 'Check that `gh auth status` passes, then run the command again.',
    });
  }

  return commentPagesSchema
    .parse(listed.json())
    .flat()
    .map((comment) => ({ author: comment.user?.login ?? null, body: comment.body }));
}
