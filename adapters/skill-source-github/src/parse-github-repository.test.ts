import { expect, test } from 'bun:test';
import { parseGitHubRepository } from './parse-github-repository';

test('it reads a GitHub URL that ends in .git and gives the plain address', () => {
  expect(parseGitHubRepository('https://github.com/example/skills.git')).toStrictEqual({
    owner: 'example',
    name: 'skills',
    repository: 'https://github.com/example/skills',
  });
});

test.each([
  ['plain http', 'http://github.com/example/skills'],
  ['another host', 'https://gitlab.example/example/skills'],
  ['a tree URL', 'https://github.com/example/skills/tree/main'],
  ['a URL with a query', 'https://github.com/example/skills?tab=readme'],
  ['a URL with a user', 'https://someone@github.com/example/skills'],
])('it refuses %s', (_label, repository) => {
  expect(parseGitHubRepository(repository)).toBeNull();
});
