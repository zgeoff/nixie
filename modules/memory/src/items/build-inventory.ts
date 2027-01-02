interface InventoryItem {
  readonly itemID: string;
  readonly version: number;
}

// Compare every item in one state, including items beyond the first page and ones
// whose words cannot be read. No words or item IDs travel back in the digest.
export function buildInventory(items: readonly InventoryItem[]): string {
  const entries = items.map((item) => JSON.stringify([item.itemID, item.version])).toSorted();

  return new Bun.CryptoHasher('sha256').update(JSON.stringify(entries)).digest('hex');
}
