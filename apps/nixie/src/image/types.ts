// What the served run saw while it was up: the client page, the operations a device signed in with
// a code from nixie enrol-code lists, and the status a wrong token got.
export interface ServedObservations {
  readonly run: RunResult;
  readonly url: string;
  readonly page: string;
  readonly operations: readonly string[];
  readonly refusedStatus: number | null;
}

export interface RunResult {
  readonly exitCode: number | null;
  readonly output: string;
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

  // nixie check-encoder in the image, on the encoder it carries.
  readonly encoderCheck: RunResult;

  // A run with a port, which serves the API and the web client on loopback.
  readonly served: ServedObservations;
}
