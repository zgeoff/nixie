// The origin that a provider of the garden's model answers at.
export function toModelOrigin(provider: string): string {
  return provider === 'greenhouse'
    ? 'https://models.garden.test'
    : `https://${provider}.garden.test`;
}
