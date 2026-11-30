import type { SkillSource } from '@heynixie/skills';
import { parseGitHubRepository } from './parse-github-repository';
import type { ReadPage } from './read-github-skill';
import { readGitHubSkill } from './read-github-skill';

const exampleRepository = 'https://github.com/example/skills';

export function buildGitHubSkillSource(readPage: ReadPage): SkillSource {
  return {
    label: 'GitHub',
    exampleRepository,
    refuseRepository: (address) =>
      parseGitHubRepository(address) === null ? refuseAddress(address) : null,
    readSkill: async (request, limits) => {
      const repository = parseGitHubRepository(request.repository);

      if (repository === null) {
        return { status: 'refused', reason: refuseAddress(request.repository) };
      }

      const read = await readGitHubSkill(
        readPage,
        { ...repository, path: request.path, commit: request.commit },
        limits,
      );

      return read.status === 'ok'
        ? { status: 'ok', repository: repository.repository, skill: read.skill }
        : read;
    },
  };
}

function refuseAddress(address: string): string {
  return `${address} is not a GitHub repository URL; give one such as ${exampleRepository}`;
}
