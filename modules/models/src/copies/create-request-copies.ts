import type { FileStorage } from '@heynixie/files';
import invariant from 'tiny-invariant';

export interface RequestCopiesOptions {
  // In a folder of its own, outside the one that a backup reads.
  readonly storage: FileStorage;

  // Whether nixie keeps copies until the user first turns them on or off.
  readonly startsOn: boolean;

  // How long a copy stays, and how many bytes all of them may take. The oldest go first.
  readonly days: number;
  readonly bytes: number;

  // From the secrets service: cuts every secret nixie knows out of a body.
  readonly scrubText: (text: string) => string;

  // The browser reads original copies in the user's name. Other callers get a file reference.
  readonly ownerActorID?: string;
}

export interface RequestCopies extends RequestCopiesOptions {
  // The requests whose copies this run of nixie is writing now.
  readonly writing: Set<string>;
}

// Offers to keep a copy of each request, for a distribution that passes it to the models feature.
export function createRequestCopies(options: RequestCopiesOptions): RequestCopies {
  invariant(
    !options.storage.isInStore,
    "keep the copies of requests outside nixie's store, because every backup of the store would hold them",
  );

  return { ...options, writing: new Set() };
}
