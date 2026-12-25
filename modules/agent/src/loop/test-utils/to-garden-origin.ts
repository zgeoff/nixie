// The address that a provider of the garden's models answers at.
export function toGardenOrigin(provider: string): string {
  return provider === 'greenhouse'
    ? 'https://models.garden.test'
    : `https://${provider}.garden.test`;
}
