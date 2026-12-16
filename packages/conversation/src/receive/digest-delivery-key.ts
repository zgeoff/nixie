export function digestDeliveryKey(key: string): string {
  return new Bun.CryptoHasher('sha256').update(key).digest('hex');
}
