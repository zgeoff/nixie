// Why the preview link led to no preview, from the status it answered, and what to do about it.
export function pickLinkRefusal(status: number): { reason: string; hint: string } {
  if (status === 202) {
    return {
      reason: 'is still building',
      hint: 'A build takes minutes; run `bun verify attach` again until it passes.',
    };
  }

  if (status === 502) {
    return {
      reason: 'failed to deploy',
      hint: "Opening the link again does not retry the build. Read the reason on the link's page, then push a fix or press the page's retry button.",
    };
  }

  if (status === 410) {
    return {
      reason: 'has ended',
      hint: 'Nothing serves at this link any more; run `bun verify use --target local` to check the change there.',
    };
  }

  return {
    reason: `is not ready: its link answered ${String(status)}`,
    hint: 'Run `bun verify attach` again in a minute.',
  };
}
