export interface StubGuestDisk {
  readonly files: Map<string, Uint8Array<ArrayBuffer>>;
}

export function buildStubGuestDisk(): StubGuestDisk {
  return { files: new Map() };
}
