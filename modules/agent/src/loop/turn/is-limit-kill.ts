const KILLED_FOR_MEMORY = /^the guest ran out of memory in its \d+ MiB sandbox$/u;

// Whether a failed request's detail is only the sentence that the model provider writes for a memory
// kill. Any other detail may hold an error's own message, which the owner never reads.
export function isLimitKill(detail: string): boolean {
  return KILLED_FOR_MEMORY.test(detail);
}
