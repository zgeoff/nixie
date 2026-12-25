export interface StartSwitches {
  // runs the model's code in Docker containers; without it, nixie has no code tools
  readonly hasCode: boolean;

  // draws previews of screens and unpacks the packages of widgets in Docker containers, on the image
  // built from the worktree; without it, nixie draws nothing and takes no package
  readonly hasDrawing: boolean;

  // copies the store on a schedule, and gives the checks a job that ships the copies; without it, each
  // check that moves the clock an hour would meet a late backup
  readonly hasBackups: boolean;
}

// What a start of the test build turns on, each by its own variable set to 1.
export function pickStartSwitches(
  env: Readonly<Record<string, string | undefined>>,
): StartSwitches {
  return {
    hasCode: env['NIXIE_VERIFY_CODE'] === '1',
    hasDrawing: env['NIXIE_VERIFY_DRAW'] === '1',
    hasBackups: env['NIXIE_VERIFY_BACKUPS'] === '1',
  };
}
