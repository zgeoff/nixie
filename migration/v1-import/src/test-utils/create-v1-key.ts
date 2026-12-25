export interface V1Key {
  // The key as keys.db holds it, wrapped under the deployment key.
  readonly wrapped: Uint8Array;

  // Seals one part, bound to the additional data that v1 gave it.
  readonly seal: (additionalData: string, part: string | Uint8Array) => Promise<Uint8Array>;
}

// A data key as v1 made one for each record and each widget, under a deployment key given as base64.
// It is written from v1's documented sealing rules, so unit tests need no v1 code.
export async function createV1Key(deploymentKeyText: string): Promise<V1Key> {
  const deploymentKey = await crypto.subtle.importKey(
    'raw',
    Buffer.from(deploymentKeyText, 'base64'),
    'AES-KW',
    false,
    ['wrapKey'],
  );

  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
  ]);

  const wrapped = await crypto.subtle.wrapKey('raw', dataKey, deploymentKey, 'AES-KW');

  return {
    wrapped: new Uint8Array(wrapped),
    seal: async (additionalData, part) => {
      const iv = crypto.getRandomValues(new Uint8Array(12));

      const plain =
        typeof part === 'string' ? new TextEncoder().encode(part) : new Uint8Array(part);

      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(additionalData) },
        dataKey,
        plain,
      );

      return new Uint8Array([...iv, ...new Uint8Array(sealed)]);
    },
  };
}
