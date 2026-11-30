import type { SkillSource } from '../skill/skill-source';

export interface StubSkillSourceOptions {
  readonly repository: string;
  readonly files: Readonly<Record<string, string>>;
}

export interface StubSkillSource {
  readonly commit: string;
  readonly source: SkillSource;
}

const stubCommit = '3f6c1a528e0b4d7a9c215b7e4f0d9a133f6c1a52';

// Serves the files of one repository at one commit, and skips the dot paths of a skill's folder as
// a real source does.
export function createStubSkillSource(options: StubSkillSourceOptions): StubSkillSource {
  return {
    commit: stubCommit,
    source: {
      label: 'Example host',
      exampleRepository: 'https://git.example/example/skills',
      refuseRepository: () => null,
      readSkill: (request) => {
        if (request.repository !== options.repository || request.commit !== stubCommit) {
          return Promise.resolve({
            status: 'refused',
            reason: `${request.repository} has no commit ${request.commit}`,
          });
        }

        const files = Object.entries(options.files)
          .filter(([path]) => path.startsWith(`${request.path}/`))
          .map(([path, text]) => ({ path: path.slice(request.path.length + 1), text }));

        return Promise.resolve({
          status: 'ok',
          repository: options.repository,
          skill: {
            files: files.filter((file) => !isDotPath(file.path)),
            skipped: files.filter((file) => isDotPath(file.path)).map((file) => file.path),
            signature: { status: 'unsigned' },
          },
        });
      },
    },
  };
}

function isDotPath(path: string): boolean {
  return path.split('/').some((part) => part.startsWith('.'));
}
