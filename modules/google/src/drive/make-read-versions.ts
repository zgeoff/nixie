const MOST_KEPT = 500;

export interface ReadVersions {
  readonly findVersion: (threadID: string, googleID: string) => string | null;
  readonly keepVersion: (threadID: string, googleID: string, version: string) => void;
}

// The version of each file that a thread last read, in memory alone. The oldest go once there are many.
export function makeReadVersions(): ReadVersions {
  const versions = new Map<string, string>();

  return {
    findVersion: (threadID, googleID) => versions.get(toKey(threadID, googleID)) ?? null,
    keepVersion: (threadID, googleID, version) => {
      const key = toKey(threadID, googleID);

      versions.delete(key);
      versions.set(key, version);

      const [oldest] = versions.keys();

      if (versions.size > MOST_KEPT && oldest !== undefined) {
        versions.delete(oldest);
      }
    },
  };
}

function toKey(threadID: string, googleID: string): string {
  return `${threadID}|${googleID}`;
}
