export interface ServedVersion {
  // the image of the pod's nixie container, and of the StatefulSet's template
  readonly podImage: string;
  readonly templateImage: string;
  readonly isReady: boolean;
  readonly generation: number | undefined;
  readonly observedGeneration: number | undefined;
  readonly currentRevision: string | undefined;
  readonly updateRevision: string | undefined;
  readonly podRevision: string | undefined;

  // The version the caller expects, such as the one a deploy just applied.
  readonly expected: string | undefined;
}

export type VersionPick =
  | { readonly kind: 'served'; readonly version: string }
  | { readonly kind: 'refused'; readonly message: string };

// A pod still on the old image after a rollout serves the old release, so the version check reads
// the pod's image and compares it with the template's.
export function pickVersionRefusal(served: ServedVersion): VersionPick {
  const version = parseImageVersion(served.podImage);

  if (version === null) {
    return {
      kind: 'refused',
      message: `nixie's pod runs ${served.podImage}, which names no version`,
    };
  }

  if (served.podImage !== served.templateImage) {
    return {
      kind: 'refused',
      message: `nixie's pod runs ${version}, and its StatefulSet asks for ${parseImageVersion(served.templateImage) ?? served.templateImage}: the rollout has not finished`,
    };
  }

  if (!served.isReady) {
    return { kind: 'refused', message: `nixie's pod runs ${version}, and is not ready` };
  }

  if (served.expected !== undefined && served.expected !== version) {
    return {
      kind: 'refused',
      message: `nixie's pod runs ${version}, and the deploy expects ${served.expected}`,
    };
  }

  const unfinished = `nixie's pod runs ${version}, but the rollout has not finished`;

  if (served.generation === undefined || served.observedGeneration !== served.generation) {
    return {
      kind: 'refused',
      message: `${unfinished}: generation ${served.generation ?? 'unknown'}, observed ${served.observedGeneration ?? 'unknown'}`,
    };
  }

  if (
    served.updateRevision === undefined ||
    served.updateRevision === '' ||
    served.currentRevision !== served.updateRevision
  ) {
    return {
      kind: 'refused',
      message: `${unfinished}: StatefulSet revision ${served.currentRevision ?? 'unknown'}, update revision ${served.updateRevision ?? 'unknown'}`,
    };
  }

  if (served.podRevision !== served.updateRevision) {
    return {
      kind: 'refused',
      message: `${unfinished}: pod revision ${served.podRevision ?? 'unknown'}, update revision ${served.updateRevision}`,
    };
  }

  return { kind: 'served', version };
}

// `ghcr.io/zgeoff/nixie:0.73.0@sha256:…` holds the version 0.73.0.
function parseImageVersion(image: string): string | null {
  const tagged = /:(?<version>\d+\.\d+\.\d+[^@]*)(?:@|$)/u.exec(
    image.slice(image.lastIndexOf('/')),
  );

  return tagged?.groups?.['version'] ?? null;
}
