// Whether a text is a card number: 12 to 19 digits, with spaces or dashes between them, whose last
// digit fits the rest by the Luhn sum that every card number keeps.
export function isCardNumber(text: string): boolean {
  const digits = text.replaceAll(/[\s-]/gu, '');

  return /^\d{12,19}$/u.test(digits) && calculateLuhnSum(digits) % 10 === 0;
}

function calculateLuhnSum(digits: string): number {
  return digits
    .split('')
    .toReversed()
    .reduce((sum, digit, index) => {
      const value = index % 2 === 0 ? Number(digit) : Number(digit) * 2;

      return sum + (value > 9 ? value - 9 : value);
    }, 0);
}
