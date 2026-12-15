type ReadHeld = () => readonly string[];

export function buildHeldToolReader(previous: ReadHeld | undefined, collect: ReadHeld): ReadHeld {
  return previous === undefined ? collect : () => [...previous(), ...collect()];
}
