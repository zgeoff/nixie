import { buildMoneyTotal } from '@heynixie/wire/computer';

const labelPattern =
  /(?:^|[^a-z])(?:grand total|order total|total due|total to pay|total amount|total price|amount due|amount to pay|due today|total today|to pay|total)(?![a-z])/giu;

// Lines that name a total that is not what the checkout charges
const notChargedPattern =
  /sub-?\s?total|total (?:savings|saved|discount|tax|vat|shipping|before|excl)|you save|saved/iu;

interface Candidate {
  readonly total: string | null;
}

// Reads the checkout's total from the visible text of a page: the amount after a "total" label, as
// `8.00 EUR`. It returns null when the text holds no such total, when the amount names no single
// currency, or when 2 labelled lines disagree.
export function findPageTotal(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line !== '');

  const candidates = lines.flatMap((line, index): Candidate[] => {
    if (notChargedPattern.test(line)) {
      return [];
    }

    // each label owns the text up to the next label, so one line can hold several totals
    const labels = [...line.matchAll(labelPattern)];

    return labels.flatMap((label, labelIndex): Candidate[] => {
      const start = label.index + label[0].length;
      const next = labels[labelIndex + 1];

      const amount =
        toCandidate(line.slice(start, next?.index)) ??
        (next === undefined ? toCandidate(lines[index + 1] ?? '') : undefined);

      return amount === undefined ? [] : [amount];
    });
  });

  if (candidates.length === 0 || candidates.some((candidate) => candidate.total === null)) {
    return null;
  }

  const totals = new Set(candidates.map((candidate) => candidate.total));

  return totals.size === 1 ? (candidates[0]?.total ?? null) : null;
}

// Symbols that only one currency uses. A symbol that several currencies share, such as `$`, is
// absent on purpose: a total in one counts as no total found.
const symbolCurrencies: Readonly<Record<string, string>> = {
  US$: 'USD',
  CA$: 'CAD',
  AU$: 'AUD',
  NZ$: 'NZD',
  HK$: 'HKD',
  R$: 'BRL',
  '€': 'EUR',
  '£': 'GBP',
  '₹': 'INR',
  '₩': 'KRW',
  '₽': 'RUB',
  '₺': 'TRY',
  '₪': 'ILS',
  '₫': 'VND',
  '₴': 'UAH',
  '₦': 'NGN',
  '฿': 'THB',
};

const sharedSymbols = ['$', '¥'];

const markAlternatives = [...Object.keys(symbolCurrencies), ...sharedSymbols]
  .toSorted((first, second) => second.length - first.length)
  .map((mark) => mark.replaceAll(/[$]/gu, String.raw`\$`))
  .join('|');

const numberPattern = String.raw`\d{1,3}(?:[   .,]\d{3})+(?:[.,]\d{1,3})?|\d+(?:[.,]\d{1,3})?`;

const amountPattern = new RegExp(
  String.raw`(?:(?<before>[A-Z]{3}|${markAlternatives})\s?)?(?<number>${numberPattern})(?:\s?(?<after>[A-Z]{3}|${markAlternatives}))?`,
  'gu',
);

function toCandidate(text: string): Candidate | undefined {
  amountPattern.lastIndex = 0;

  const found = amountPattern.exec(text);

  if (found?.groups === undefined) {
    return undefined;
  }

  const mark = found.groups['before'] ?? found.groups['after'];
  const amount = found.groups['number'] ?? '';
  const currency = mark === undefined ? null : toCurrency(mark);

  return { total: currency === null ? null : buildMoneyTotal(amount, currency) };
}

const isoCodes = new Set(Intl.supportedValuesOf('currency'));

function toCurrency(mark: string): string | null {
  const symbol = symbolCurrencies[mark];

  if (symbol !== undefined) {
    return symbol;
  }

  return isoCodes.has(mark) ? mark : null;
}
