import invariant from 'tiny-invariant';

const MAX_ATTEMPTS = 8;

// Makes short IDs until one is free. Two rows that share one would let a call name the wrong row.
export async function readFreeShortID(
  createShortID: () => string,
  isTaken: (shortID: string) => Promise<boolean>,
): Promise<string> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const shortID = createShortID();

    if (!(await isTaken(shortID))) {
      return shortID;
    }
  }

  invariant(false, 'a short ID is free within a few attempts');
}
