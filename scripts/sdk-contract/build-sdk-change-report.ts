export interface SDKChange {
  readonly isVersionChanged: boolean;
  readonly isFork: boolean;
}

export interface SDKChangeReport {
  readonly shouldRun: boolean;
  readonly summary: string;
  readonly warning: string | null;
}

const forkWarning =
  'This fork pull request changes the Agent SDK version, but a fork gets no secrets, so the contract suite did not run. Run the whole test:model-api lane by hand in an imp, as docs/runbooks/sdk-contract-suite.md says, and post its output on the pull request.';

// A fork's bump must not read as a pass, so its report carries a warning that the step prints as
// an annotation on the check.
export function buildSDKChangeReport(change: SDKChange): SDKChangeReport {
  if (!change.isVersionChanged) {
    return {
      shouldRun: false,
      summary:
        'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n',
      warning: null,
    };
  }

  if (change.isFork) {
    return { shouldRun: false, summary: `${forkWarning}\n`, warning: forkWarning };
  }

  return {
    shouldRun: true,
    summary: 'The pull request changes the Agent SDK version, so the contract suite runs.\n',
    warning: null,
  };
}
