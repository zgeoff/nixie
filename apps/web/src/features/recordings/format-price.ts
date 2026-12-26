// A price as a field takes it back, such as 0.000096, which JavaScript alone writes as 9.6e-5.
export function formatPrice(dollars: number): string {
  const text = String(dollars);

  return text.includes('e') ? dollars.toFixed(12).replace(/\.?0+$/u, '') : text;
}
