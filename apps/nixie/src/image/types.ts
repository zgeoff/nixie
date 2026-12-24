// Where a check reaches a running nixie, and the name its requests carry.
export interface CheckConnection {
  readonly url: string;
  readonly clientName: string;
  readonly fetch: typeof fetch;
}

// What a check saw at a nixie's origin: the client page, and the operations a device signed in with
// a code from nixie enrol-code lists.
export interface ClientObservations {
  readonly url: string;
  readonly page: string;
  readonly operations: readonly string[];
}

// What the served run saw while it was up, with the status a wrong token got.
export interface ServedObservations extends ClientObservations {
  readonly run: RunResult;
  readonly refusedStatus: number | null;
}

export interface RunResult {
  readonly exitCode: number | null;
  readonly output: string;
}

// The operations a session listed, or the status of its refusal.
export type ListedOperations = readonly string[] | number | null;

// What the check of the Compose recipe saw.
export interface RecipeObservations {
  // Each command that must end well, by the step it is.
  readonly steps: Readonly<Record<string, RunResult>>;
  readonly served: Omit<ClientObservations, 'operations'> & {
    readonly operations: ListedOperations;
  };

  // A second nixie, started on the data of the one that runs.
  readonly second: RunResult;
  readonly hasShipped: boolean;

  // The passwords of the storage that nixie's container holds.
  readonly heldPasswords: readonly string[];

  // What the same session got after a restart, then after a restore.
  readonly keptOperations: ListedOperations;
  readonly endedSession: ListedOperations;

  // What the volume of fetched backups still holds once the copy is deleted.
  readonly fetchedCopies: string;
}

// What the image check saw. Each run is one container on the same store, in order.
export interface ImageObservations {
  readonly user: string;
  readonly appFiles: readonly string[];
  readonly install: RunResult;
  readonly reinstall: RunResult;
  readonly start: RunResult;
  readonly restart: RunResult;
  readonly wrongKey: RunResult;
  readonly missingKey: RunResult;

  // nixie sandbox-manifest in the image, and the code image that the build was given, or empty for
  // none.
  readonly sandboxManifest: RunResult;
  readonly codeImage: string;

  // nixie check-encoder in the image, on the encoder it carries.
  readonly encoderCheck: RunResult;

  // A run with a port, which serves the API and the web client on loopback.
  readonly served: ServedObservations;
}
