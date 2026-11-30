export interface GitHubSource {
  readonly owner: string;
  readonly name: string;
  readonly repository: string;

  readonly path: string;
  readonly commit: string;
}

export function parseGitHubRepository(
  text: string,
): { readonly owner: string; readonly name: string; readonly repository: string } | null {
  const url = URL.parse(text.trim());

  const isPlain =
    url !== null &&
    url.protocol === 'https:' &&
    url.hostname === 'github.com' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    url.search === '' &&
    url.hash === '';

  if (!isPlain) {
    return null;
  }

  const groups = /^\/(?<owner>[A-Za-z\d-]{1,39})\/(?<name>[\w.-]{1,100}?)(?:\.git)?\/?$/u.exec(
    url.pathname,
  )?.groups;

  const owner = groups?.['owner'];
  const name = groups?.['name'];

  if (owner === undefined || name === undefined || name === '.' || name === '..') {
    return null;
  }

  return { owner, name, repository: `https://github.com/${owner}/${name}` };
}
