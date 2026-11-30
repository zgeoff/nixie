export type CommitSignature =
  | { readonly status: 'unsigned' }
  | { readonly status: 'verified' }
  | { readonly status: 'unverified'; readonly reason: string };

export interface SkillSourceRequest {
  readonly repository: string;
  readonly path: string;

  readonly commit: string;
}

export interface SkillSourceLimits {
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
}

export interface SourcedSkill {
  readonly files: readonly { readonly path: string; readonly text: string }[];
  readonly skipped: readonly string[];

  readonly signature: CommitSignature;
}

export type SkillSourceRead =
  | {
      readonly status: 'ok';

      // The repository's canonical address, which the lock entry records.
      readonly repository: string;
      readonly skill: SourcedSkill;
    }
  | { readonly status: 'refused'; readonly reason: string };

// Where a published skill is read from. The adapter that fills it holds the service's address
// forms and its API, and refuses a repository that it cannot read.
export interface SkillSource {
  // How the tool's description names the service, such as the name of a code host.
  readonly label: string;
  readonly exampleRepository: string;

  // The reason a repository address is not one this source reads, or null when it is.
  readonly refuseRepository: (repository: string) => string | null;

  readonly readSkill: (
    request: SkillSourceRequest,
    limits: SkillSourceLimits,
  ) => Promise<SkillSourceRead>;
}
