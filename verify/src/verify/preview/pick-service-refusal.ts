import { redactAddresses } from './redact-addresses';

export interface ServiceFailure {
  readonly kind: string;

  // the name of the service's own refusal, such as `machine-no-room`
  readonly code?: string | undefined;
  readonly message: string;
}

// What to say of a failed command of the preview service's CLI, and what to do about it.
export function pickServiceRefusal(
  failure: ServiceFailure,
  serviceURL: string,
): { message: string; hint: string } {
  const reason = redactAddresses(failure.message, serviceURL);

  if (failure.code === 'machine-no-room' || failure.code === 'busy') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'The preview itself is fine. Run the same command again in a few minutes.',
    };
  }

  if (failure.kind === 'unavailable') {
    return {
      message: 'the preview service did not answer',
      hint: 'Check that STICKYBEAK_URL names the preview service and that it is up, then run the command again.',
    };
  }

  if (failure.code === 'UNAUTHORIZED') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'Set STICKYBEAK_TOKEN to a token the preview service accepts, then run the command again.',
    };
  }

  if (failure.code === 'preview-ended') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'Nothing serves it any more; run `bun verify use --target local` to check the change there.',
    };
  }

  if (failure.code === 'service-not-found') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'Add the service to preview/compose.yaml, push, then run `bun verify attach --restart`.',
    };
  }

  if (failure.code === 'run-interrupted') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'The command may still be running in the preview. Check what it changed before you run it again.',
    };
  }

  if (failure.kind === 'refused') {
    return {
      message: `the preview service refused: ${reason}`,
      hint: 'Run `bun verify attach --restart` to open the preview again, then run the command again.',
    };
  }

  return {
    message: `the preview service's command failed: ${reason}`,
    hint: 'Check STICKYBEAK_URL and STICKYBEAK_TOKEN, then run the command again.',
  };
}
