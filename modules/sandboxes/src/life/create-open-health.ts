// The persistent kinds whose last open failed, until one opens.
export interface OpenHealth {
  readonly recordOpened: (kind: string) => void;
  readonly recordFailed: (kind: string) => void;
  readonly listFailed: () => readonly string[];
}

export function createOpenHealth(): OpenHealth {
  const failed = new Set<string>();

  return {
    recordOpened: (kind) => {
      failed.delete(kind);
    },
    recordFailed: (kind) => {
      failed.add(kind);
    },
    listFailed: () => [...failed],
  };
}
