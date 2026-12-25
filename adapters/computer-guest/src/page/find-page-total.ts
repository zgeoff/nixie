import { DOLLAR_MARK, buildMoneyTotal } from '../money/build-money-total.ts';

const LABEL_PATTERN =
  /(?:^|[^a-z])(?:grand total|order total|total due|total to pay|total amount|total price|amount due|amount to pay|due today|total today|to pay|total)(?![a-z])/giu;

// Lines that name a total that is not what the checkout charges
const NOT_CHARGED_PATTERN =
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
    if (NOT_CHARGED_PATTERN.test(line) || line.search(LABEL_PATTERN) === -1) {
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

// Symbols that only one currency uses. A bare `$` reads as the dollar mark, which the call's declared
// currency names. `¥` stays unread, because its currencies differ in their digits.
const SYMBOL_CURRENCIES: Readonly<Record<string, string>> = {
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

const SHARED_SYMBOLS = ['$', '¥'];

const MARK_ALTERNATIVES = [...Object.keys(SYMBOL_CURRENCIES), ...SHARED_SYMBOLS]
  .toSorted((first, second) => second.length - first.length)
  .map((mark) => mark.replaceAll(/[$]/gu, String.raw`\$`))
  .join('|');

const NUMBER_PATTERN = String.raw`\d{1,3}(?:[   .,]\d{3})+(?:[.,]\d{1,3})?|\d+(?:[.,]\d{1,3})?`;

const AMOUNT_PATTERN = new RegExp(
  String.raw`(?<minus>(?<!\w)[-−])?(?:(?<before>(?<![A-Za-z])[A-Z]{3}|${MARK_ALTERNATIVES})\s?(?<inner>[-−])?)?(?<number>${NUMBER_PATTERN})(?:\s?(?<after>[A-Z]{3}(?![A-Za-z])|${MARK_ALTERNATIVES}))?`,
  'gu',
);

// Every amount on the line is a candidate, wherever it sits beside its label. An unmarked amount
// counts, as no single currency, when it has cents or the line has no marked amount, so a count such
// as `(2 items)` beside a marked total is left alone.
const CENTS_PATTERN = /[.,]\d{2}$/u;

function collectCandidates(text: string): Candidate[] {
  const amounts = [...text.matchAll(AMOUNT_PATTERN)].map((found) => ({
    mark: pickMark(found.groups?.['before'], found.groups?.['after']),
    amount: found.groups?.['number'] ?? '',

    // a refund is no charge
    isNegative: (found.groups?.['minus'] ?? found.groups?.['inner']) !== undefined,
  }));

  const hasMarked = amounts.some((found) => found.mark !== undefined);

  return amounts
    .filter((found) => !hasMarked || found.mark !== undefined || CENTS_PATTERN.test(found.amount))
    .map((found) => {
      const currency = found.mark === undefined || found.isNegative ? null : toCurrency(found.mark);

      return { total: currency === null ? null : buildMoneyTotal(found.amount, currency) };
    });
}

const ISO_CODES = new Set(Intl.supportedValuesOf('currency'));

// An ISO code names the currency outright, so it wins over a symbol on the other side, as in
// `$8.00 CAD`
function pickMark(before: string | undefined, after: string | undefined): string | undefined {
  if (after !== undefined && ISO_CODES.has(after)) {
    return after;
  }

  return before ?? after;
}

function toCurrency(mark: string): string | null {
  if (mark === '$') {
    return DOLLAR_MARK;
  }

  const symbol = SYMBOL_CURRENCIES[mark];

  if (symbol !== undefined) {
    return symbol;
  }

  return ISO_CODES.has(mark) ? mark : null;
}

function isBareAmount(text: string): boolean {
  return new RegExp(`^(?:${AMOUNT_PATTERN.source})$`, 'u').test(text);
}
