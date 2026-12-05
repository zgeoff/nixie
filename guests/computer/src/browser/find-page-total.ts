import { buildMoneyTotal } from '@heynixie/wire/computer';

const labelPattern =
  /(?:^|[^a-z])(?:grand total|order total|total due|total to pay|total amount|total price|amount due|amount to pay|due today|total today|to pay|total)(?![a-z])/giu;

// Lines that name a total that is not what the checkout charges
const notChargedPattern =
  /sub-?\s?total|total (?:savings|saved|discount|tax|vat|shipping|before|excl)|you save|saved/iu;

interface Candidate {
  readonly total: string | null;
}

// Reads the checkout's total from the visible text of a page: the amount beside a "total" label, as
// `8.00 EUR`. It returns null when the text holds no such total, when an amount names no single
// currency, or when 2 amounts on labelled lines disagree.
export function findPageTotal(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line !== '');

  const candidates = lines.flatMap((line, index): Candidate[] => {
    if (notChargedPattern.test(line) || line.search(labelPattern) === -1) {
      return [];
    }

    const own = collectCandidates(line);

    if (own.length > 0) {
      return own;
    }

    // a label alone on its line names the amount on the line after it, or a bare amount just before
    const before = lines[index - 1] ?? '';
    const bareBefore = isBareAmount(before) ? collectCandidates(before) : [];

    return [bareBefore, collectCandidates(lines[index + 1] ?? '')].flat();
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

// Every amount on the line is a candidate, wherever it sits beside its label, so a line such as
// `Order total 8.00 USD, 80.00 USD due today` names 2 totals. An amount with no currency mark counts
// only when the line has no marked amount, and then as a total with no single currency.
function collectCandidates(text: string): Candidate[] {
  const amounts = [...text.matchAll(amountPattern)].map((found) => ({
    mark: found.groups?.['before'] ?? found.groups?.['after'],
    amount: found.groups?.['number'] ?? '',
  }));

  const marked = amounts.filter((found) => found.mark !== undefined);

  if (marked.length === 0) {
    return amounts.length === 0 ? [] : [{ total: null }];
  }

  return marked.map((found) => {
    const currency = found.mark === undefined ? null : toCurrency(found.mark);

    return { total: currency === null ? null : buildMoneyTotal(found.amount, currency) };
  });
}

const isoCodes = new Set(Intl.supportedValuesOf('currency'));

function toCurrency(mark: string): string | null {
  const symbol = symbolCurrencies[mark];

  if (symbol !== undefined) {
    return symbol;
  }

  return isoCodes.has(mark) ? mark : null;
}

function isBareAmount(text: string): boolean {
  return new RegExp(`^(?:${amountPattern.source})$`, 'u').test(text);
}
