export interface Desktop {
  readonly stop: () => void;
}

export interface RunningProcess {
  readonly pid: number;
  readonly uid: number;
  readonly argv: readonly string[];
}

export interface DiskFolders {
  readonly home: string;

  // the browser's profile
  readonly profile: string;

  // what the terminal and the commands work in
  readonly files: string;
}
