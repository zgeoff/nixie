import type { DefinitionsChange, DefinitionsRepo, PullRequestRef } from '@heynixie/definitions';
import { z } from 'zod';
import { formatGitHubMessage } from './format-github-message';
import type { GitHubOperation, GitHubPathParams } from './github-contract';
import { githubContract } from './github-contract';
import { GitHubRequestError } from './github-request-error';
import { toGitHubPath } from './to-github-path';

export interface GitHubDefinitionsOptions {
  readonly repository: string;
  readonly base: string;
  readonly readToken: () => Promise<string>;

  readonly apiURL: string;
}

export function buildGitHubDefinitionsRepo(options: GitHubDefinitionsOptions): DefinitionsRepo {
  const send = makeGitHubSender(options);

  return {
    readBaseRevision: async () => {
      const ref = await send(githubContract.readRef, { params: { branch: options.base } });

      return ref.object.sha;
    },

    readFile: async (path, revision) => {
      const file = await allowMissing(
        send(githubContract.readContent, { params: { path }, query: { ref: revision } }),
      );

      return file === null ? null : Buffer.from(file.content, 'base64').toString('utf8');
    },

    readFolder: async (path, revision) => {
      const tree = await readWholeTree(send, revision);

      const prefix = `${path}/`;

      return tree
        .filter((entry) => entry.type === 'blob' && entry.path.startsWith(prefix))
        .map((entry) => entry.path.slice(prefix.length));
    },

    readFileSizes: async (revision) => {
      const tree = await readWholeTree(send, revision);

      const blobs = tree.filter((entry) => entry.type === 'blob');

      return new Map(
        blobs.map((entry) => {
          if (entry.size === undefined) {
            throw new Error(`GitHub listed ${entry.path} in ${revision} with no size`);
          }

          return [entry.path, entry.size];
        }),
      );
    },

    writePullRequest: async (change, revision) => {
      if (change.parentRevision !== undefined) {
        const open = await readBranchPullRequest(send, options, change.branch);

        if (open?.revision !== change.parentRevision) {
          throw new Error('The pull request changed. Read the prompt again before editing.');
        }
      }

      const commit = await writeChangeCommit(send, change.parentRevision ?? revision, change);

      await writeBranch(send, change.branch, commit, change.parentRevision);

      return writeOpenPullRequest(send, options, change);
    },

    readOpenPullRequest: (branch) => readBranchPullRequest(send, options, branch),

    closePullRequest: async (pullRequestNumber) => {
      await send(githubContract.updatePull, {
        params: { number: String(pullRequestNumber) },
        body: { state: 'closed' },
      });
    },
  };
}

type GitHubInput<Operation extends GitHubOperation> = {
  readonly params: Readonly<
    Record<Exclude<GitHubPathParams<Operation['path']>, 'owner' | 'name'>, string>
  >;
} & (Operation extends { readonly query: z.ZodType }
  ? { readonly query: z.input<Operation['query']> }
  : { readonly query?: undefined }) &
  (Operation extends { readonly request: z.ZodType }
    ? { readonly body: z.input<Operation['request']> }
    : { readonly body?: undefined });

type GitHubSender = <Operation extends GitHubOperation>(
  operation: Operation,
  input: GitHubInput<Operation>,
) => Promise<z.output<Operation['response']>>;

function makeGitHubSender(options: GitHubDefinitionsOptions): GitHubSender {
  const [owner = '', name = ''] = options.repository.split('/');

  return async <Operation extends GitHubOperation>(
    operation: Operation,
    input: GitHubInput<Operation>,
  ): Promise<z.output<Operation['response']>> => {
    const query =
      input.query === undefined ? '' : `?${new URLSearchParams(input.query).toString()}`;

    const path = `${toGitHubPath(operation.path, { ...input.params, owner, name })}${query}`;

    const token = await options.readToken();

    const response = await fetch(`${options.apiURL}${path}`, {
      method: operation.method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'nixie',
        'x-github-api-version': '2022-11-28',
      },
      ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
    });

    const text = await response.text();

    if (!response.ok) {
      throw new GitHubRequestError(
        operation.method,
        path,
        response.status,
        formatGitHubMessage(parseJSON(text), [token]),
      );
    }

    const parsed = z.safeParse<Operation['response']>(operation.response, parseJSON(text));

    if (!parsed.success) {
      throw new GitHubRequestError(operation.method, path, null, parsed.error.message);
    }

    return parsed.data;
  };
}

function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function allowMissing<Value>(lookup: Promise<Value>): Promise<Value | null> {
  try {
    return await lookup;
  } catch (error) {
    if (error instanceof GitHubRequestError && error.status === 404) {
      return null;
    }

    throw error;
  }
}

async function readWholeTree(
  send: GitHubSender,
  revision: string,
): Promise<z.output<typeof githubContract.readTree.response>['tree']> {
  const tree = await send(githubContract.readTree, {
    params: { sha: revision },
    query: { recursive: '1' },
  });

  // GitHub truncates a recursive tree past its size limit, which would hide a file from a listing.
  if (tree.truncated) {
    throw new Error(`the tree of ${revision} is too large to read whole`);
  }

  return tree.tree;
}

async function readBranchPullRequest(
  send: GitHubSender,
  options: GitHubDefinitionsOptions,
  branch: string,
): Promise<(PullRequestRef & { readonly revision: string }) | null> {
  const [owner] = options.repository.split('/');

  const [found] = await send(githubContract.listPulls, {
    params: {},
    query: { state: 'open', head: `${owner}:${branch}`, base: options.base },
  });

  return found === undefined
    ? null
    : { number: found.number, url: found.html_url, revision: found.head.sha };
}

async function writeChangeCommit(
  send: GitHubSender,
  revision: string,
  change: DefinitionsChange,
): Promise<string> {
  const parent = await send(githubContract.readCommit, { params: { sha: revision } });

  const entries = [...change.files].map(([path, text]) =>
    text === null
      ? { path, mode: '100644' as const, type: 'blob' as const, sha: null }
      : { path, mode: '100644' as const, type: 'blob' as const, content: text },
  );

  const tree = await send(githubContract.createTree, {
    params: {},
    body: { base_tree: parent.tree.sha, tree: entries },
  });

  const commit = await send(githubContract.createCommit, {
    params: {},
    body: { message: change.message, tree: tree.sha, parents: [parent.sha] },
  });

  return commit.sha;
}

async function writeBranch(
  send: GitHubSender,
  branch: string,
  commit: string,
  parentRevision: string | undefined,
): Promise<void> {
  const existing = await allowMissing(send(githubContract.readRef, { params: { branch } }));

  if (parentRevision !== undefined && existing?.object.sha !== parentRevision) {
    throw new Error('The pull request changed. Read the prompt again before editing.');
  }

  if (existing === null) {
    await send(githubContract.createRef, {
      params: {},
      body: { ref: `refs/heads/${branch}`, sha: commit },
    });

    return;
  }

  await send(githubContract.updateRef, {
    params: { branch },
    body: { sha: commit, force: parentRevision === undefined },
  });
}

async function writeOpenPullRequest(
  send: GitHubSender,
  options: GitHubDefinitionsOptions,
  change: DefinitionsChange,
): Promise<PullRequestRef> {
  const found = await readBranchPullRequest(send, options, change.branch);

  if (found === null && change.parentRevision !== undefined) {
    throw new Error('The pull request closed while the prompt was being edited.');
  }

  const pull =
    found === null
      ? await send(githubContract.createPull, {
          params: {},
          body: { title: change.title, body: change.body, head: change.branch, base: options.base },
        })
      : await send(githubContract.updatePull, {
          params: { number: String(found.number) },
          body: { title: change.title, body: change.body },
        });

  return { number: pull.number, url: pull.html_url };
}
