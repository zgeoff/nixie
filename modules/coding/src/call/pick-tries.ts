// A send waits for as long as it takes you to give the service a key that it accepts, which would use
// up the usual number of tries.
const MOST_TRIES = 5000;

export function pickTries(): number {
  return MOST_TRIES;
}
