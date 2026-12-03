export interface SDKChange {
  readonly isVersionChanged: boolean;
  readonly isFork: boolean;
  readonly hasModelKey: boolean;
}

export interface SDKChangeReport {
  readonly shouldRun: boolean;
  readonly summary: string;
  readonly warning: string | null;
  readonly exitCode: 0 | 1;
}

const forkWarning =
  'This fork pull request changes the Agent SDK version, but a fork gets no secrets, so the contract suite did not run. Run the whole test:model-api lane by hand in an imp, as docs/runbooks/sdk-contract-suite.md says, and post its output on the pull request.';

const missingKeyError =
  'This pull request changes the Agent SDK version, but the repository has no OPENROUTER_API_KEY secret, so the contract suite cannot run. Add the secret, as docs/runbooks/sdk-contract-suite.md says, and run the job again.';

// A bump whose suite did not run must not read as a pass: the suite's tests skip without a
// credential. A fork's bump passes with a warning annotation, and a missing secret fails the job.
export function buildSDKChangeReport(change: SDKChange): SDKChangeReport {
  if (!change.isVersionChanged) {
    return {
      shouldRun: false,
      summary:
        'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n',
      warning: null,
      exitCode: 0,
    };
  }

  if (change.isFork) {
    return { shouldRun: false, summary: `${forkWarning}\n`, warning: forkWarning, exitCode: 0 };
  }

  if (!change.hasModelKey) {
    return {
      shouldRun: false,
      summary: `${missingKeyError}\n`,
      warning: missingKeyError,
      exitCode: 1,
    };
  }

  return {
    shouldRun: true,
    summary: 'The pull request changes the Agent SDK version, so the contract suite runs.\n',
    warning: null,
    exitCode: 0,
  };
}
