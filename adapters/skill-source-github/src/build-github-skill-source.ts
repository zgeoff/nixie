import type { SkillSource } from '@heynixie/skills';
import { parseGitHubRepository } from './parse-github-repository';
import type { ReadPage } from './read-github-skill';
import { readGitHubSkill } from './read-github-skill';

const exampleRepository = 'https://github.com/example/skills';

export function buildGitHubSkillSource(readPage: ReadPage): SkillSource {
  return {
    label: 'GitHub',
    exampleRepository,
    readSkill: async (request, limits) => {
      const repository = parseGitHubRepository(request.repository);

      if (repository === null) {
        return {
          status: 'refused',
          reason: `${request.repository} is not a GitHub repository URL; give one such as ${exampleRepository}`,
        };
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
