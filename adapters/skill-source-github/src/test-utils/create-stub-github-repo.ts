import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { network } from '@heynixie/mock-server';
import type { PageReply } from '@heynixie/wire/fetch';
import { $ } from 'bun';
import { HttpResponse, http } from 'msw';
import type { ReadPage } from '../read-github-skill';

export interface StubGitHubRepoOptions {
  readonly owner: string;
  readonly name: string;
  readonly files: Readonly<Record<string, string | Uint8Array>>;

  readonly verification?: { readonly verified: boolean; readonly reason: string };
}

export interface StubGitHubRepo {
  readonly commit: string;
  readonly readPage: ReadPage;

  readonly gitEnv: Readonly<Record<string, string>>;
}

interface StubGit {
  readonly directory: string;
  readonly env: Readonly<Record<string, string>>;
}

export async function createStubGitHubRepo(
  directory: string,
  options: StubGitHubRepoOptions,
): Promise<StubGitHubRepo> {
  await mkdir(directory, { recursive: true });

  for (const [path, content] of Object.entries(options.files)) {
    const target = join(directory, path);

    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }

  // git exports GIT_DIR to its hooks, which would point these git calls at the repo under test.
  const git: StubGit = {
    directory,
    env: { PATH: process.env['PATH'] ?? '', HOME: directory, GIT_CONFIG_NOSYSTEM: '1' },
  };

  await $`git init -q && git add -A && git -c user.name=Publisher -c user.email=publisher@example.test commit -q -m skill`
    .cwd(directory)
    .env(git.env)
    .quiet();

  const head = await $`git rev-parse HEAD`.cwd(directory).env(git.env).text();

  const api = `https://api.github.com/repos/${options.owner}/${options.name}/git/`;
  const raw = `https://raw.githubusercontent.com/${options.owner}/${options.name}/`;

  const readStubPage = (url: string): Promise<PageReply> => {
    if (url.startsWith(`${api}commits/`)) {
      return readCommit(git, url, url.slice(`${api}commits/`.length), options);
    }

    if (url.startsWith(`${api}trees/`)) {
      const [sha = '', query] = url.slice(`${api}trees/`.length).split('?');

      return readTree(git, url, sha, query === 'recursive=1');
    }

    if (url.startsWith(raw)) {
      const [ref = '', ...parts] = url.slice(raw.length).split('/');
      const path = parts.map((part) => decodeURIComponent(part)).join('/');

      return readRaw(git, url, ref, path);
    }

    return Promise.resolve(buildJSONPage(url, 404, { message: 'Not Found' }));
  };

  // The stub answers over the test network, so the code under test sends real requests.
  network.use(
    http.get(/^https:\/\/(?:api\.github\.com|raw\.githubusercontent\.com)\//u, async (info) => {
      const page = await readStubPage(info.request.url);

      const body = page.kind === 'page' ? (page.text ?? '') : '';
      const status = page.kind === 'page' ? page.status : 500;
      const contentType = (page.kind === 'page' ? page.contentType : null) ?? 'text/plain';

      return new HttpResponse(body, { status, headers: { 'content-type': contentType } });
    }),
  );

  return { commit: head.trim(), gitEnv: git.env, readPage: readPageOverHTTP };
}

async function readCommit(
  git: StubGit,
  url: string,
  sha: string,
  options: StubGitHubRepoOptions,
): Promise<PageReply> {
  const type = await $`git cat-file -t ${sha}`.cwd(git.directory).env(git.env).quiet().nothrow();

  if (type.exitCode !== 0 || type.text().trim() !== 'commit') {
    return buildJSONPage(url, 422, { message: `No commit found for SHA: ${sha}` });
  }

  const tree = await $`git rev-parse ${`${sha}^{tree}`}`.cwd(git.directory).env(git.env).text();

  return buildJSONPage(url, 200, {
    sha,
    tree: { sha: tree.trim() },
    verification: {
      verified: options.verification?.verified ?? false,
      reason: options.verification?.reason ?? 'unsigned',
      signature: null,
      payload: null,
    },
  });
}

function buildJSONPage(url: string, status: number, body: unknown): PageReply {
  return {
    kind: 'page',
    retryAfterMs: null,
    isGated: false,
    url,
    status,
    contentType: 'application/json; charset=utf-8',
    text: JSON.stringify(body),
    links: [],
    isTruncated: false,
    blocked: null,
  };
}

async function readTree(
  git: StubGit,
  url: string,
  sha: string,
  isRecursive: boolean,
): Promise<PageReply> {
  const listing = isRecursive
    ? await $`git ls-tree -r -t -l ${sha}`.cwd(git.directory).env(git.env).quiet().nothrow()
    : await $`git ls-tree -l ${sha}`.cwd(git.directory).env(git.env).quiet().nothrow();

  if (listing.exitCode !== 0) {
    return buildJSONPage(url, 404, { message: 'Not Found' });
  }

  const tree = listing
    .text()
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [meta = '', path = ''] = line.split('\t');
      const [mode = '', type = '', entrySHA = '', size = '-'] = meta.split(/\s+/u);

      return size === '-'
        ? { path, mode, type, sha: entrySHA }
        : { path, mode, type, sha: entrySHA, size: Number(size) };
    });

  return buildJSONPage(url, 200, { sha, tree, truncated: false });
}

async function readRaw(git: StubGit, url: string, ref: string, path: string): Promise<PageReply> {
  const blob = await $`git cat-file -p ${`${ref}:${path}`}`
    .cwd(git.directory)
    .env(git.env)
    .quiet()
    .nothrow();

  const isFound = blob.exitCode === 0;
  const text = isFound ? new TextDecoder().decode(blob.bytes()) : '404: Not Found';

  return {
    kind: 'page',
    retryAfterMs: null,
    isGated: false,
    url,
    status: isFound ? 200 : 404,
    contentType: 'text/plain; charset=utf-8',
    text,
    links: [],
    isTruncated: false,
    blocked: null,
  };
}

async function readPageOverHTTP(url: string): Promise<PageReply> {
  const response = await fetch(url);

  return {
    kind: 'page',
    retryAfterMs: null,
    isGated: false,
    url,
    status: response.status,
    contentType: response.headers.get('content-type') ?? '',
    text: await response.text(),
    links: [],
    isTruncated: false,
    blocked: null,
  };
}
