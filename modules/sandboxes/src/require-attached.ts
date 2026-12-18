export function requireAttached<T>(attached: T | null): T {
  if (attached === null) {
    throw new Error(
      "this kind of sandbox is not installed: list it in the feature's uses, and turn on sandboxes() in the plan",
    );
  }

  return attached;
}
