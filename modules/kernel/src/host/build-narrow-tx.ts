// The transaction with only what the service picked. It refuses the rest when it is read, so code
// that gets past the types is refused too.
export function buildNarrowTx<Tx extends { readonly wired: unknown }>(
  service: string,
  tx: Tx,
  pick: ((tx: Omit<Tx, 'wired'>) => object) | undefined,
): Tx {
  const picked = new Set(Object.keys(pick?.(tx) ?? {}));

  return new Proxy(tx, {
    get: (target, key): unknown => {
      if (typeof key === 'string' && key !== 'wired' && picked.has(key)) {
        return Reflect.get(target, key);
      }

      throw new Error(
        `the ${service} service may not use ${String(key)} of a feature's transaction: its access does not pick it`,
      );
    },
  });
}
