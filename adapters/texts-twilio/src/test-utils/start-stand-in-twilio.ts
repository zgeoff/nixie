// The account and the key that the stand-in takes. Each is invented.
const ACCOUNT = {
  accountID: `AC${'1'.repeat(32)}`,
  keyID: `SK${'2'.repeat(32)}`,
  keySecret: 'pearTreeOrchardGateLanternQuartz',
} as const;

interface HeldMessage {
  readonly sid: string;
  readonly from: string;
  readonly to: string;
  readonly body: string;
  readonly direction: 'inbound' | 'outbound-api';
  readonly createdAtMs: number;

  // null while Twilio still queues it.
  readonly sentAtMs: number | null;
}

interface DeliveredText {
  readonly from: string;
  readonly body: string;

  // now when left out
  readonly createdAtMs?: number;

  // When the carrier sent it, the same time when left out.
  readonly sentAtMs?: number;
}

export interface StandInTwilio {
  readonly origin: string;
  readonly account: typeof ACCOUNT;

  // The assistant's number at the stand-in.
  readonly number: string;

  // Every message that it holds.
  readonly messages: HeldMessage[];

  // Each request that came with the right key, such as POST or GET ?To=….
  readonly requests: string[];
  readonly deliver: (text: DeliveredText) => void;

  // How it answers a text: it takes it, takes it and says nothing, or answers this status and takes
  // nothing.
  readonly answers: { sends: 'taken' | 'silent' | number };
  readonly stop: () => Promise<void>;
}

interface StandInOptions {
  readonly nowMs?: () => number;

  // The most messages it puts on one page, 1000 when left out, as Twilio does.
  readonly maxPageSize?: number;
}

const NUMBER = '+15550100002';
const PHONE_NUMBER = /^\+[1-9]\d{6,14}$/u;

// Twilio's Messages API on loopback, as its documentation says it answers: an API key as HTTP Basic,
// a list with the newest sent time first, times in whole seconds, and each next page by its path.
export function startStandInTwilio(options: StandInOptions = {}): StandInTwilio {
  const nowMs = options.nowMs ?? Date.now;
  const maxPageSize = options.maxPageSize ?? 1000;
  const messages: HeldMessage[] = [];
  const requests: string[] = [];
  const answers: StandInTwilio['answers'] = { sends: 'taken' };
  const path = `/2010-04-01/Accounts/${ACCOUNT.accountID}/Messages.json`;
  const basic = btoa(`${ACCOUNT.keyID}:${ACCOUNT.keySecret}`);

  const addMessage = (message: Omit<HeldMessage, 'sid'>): HeldMessage => {
    const held = {
      ...message,
      sid: `SM${(messages.length + 1).toString(16).padStart(32, '0')}`,
    };

    messages.push(held);

    return held;
  };

  const answerSend = async (request: Request): Promise<Response> => {
    const text = await request.text();

    const form = new URLSearchParams(text);

    const to = form.get('To') ?? '';

    if (typeof answers.sends === 'number') {
      return answerError(answers.sends, 'The stand-in refuses each text.');
    }

    if (!PHONE_NUMBER.test(to)) {
      return answerError(400, `Invalid 'To' Phone Number: ${to}`);
    }

    const held = addMessage({
      from: form.get('From') ?? '',
      to,
      body: form.get('Body') ?? '',
      direction: 'outbound-api',
      createdAtMs: nowMs(),
      sentAtMs: null,
    });

    if (answers.sends === 'silent') {
      await new Promise((resolve) => {
        request.signal.addEventListener('abort', resolve, { once: true });
      });
    }

    return Response.json(toWire(held), { status: 201 });
  };

  const answerRequest = (request: Request): Response | Promise<Response> => {
    const url = new URL(request.url);

    if (request.headers.get('authorization') !== `Basic ${basic}`) {
      return answerError(401, 'Authenticate');
    }

    if (url.pathname !== path) {
      return answerError(404, 'The requested resource was not found');
    }

    if (request.method === 'POST') {
      requests.push('POST');

      return answerSend(request);
    }

    requests.push(`GET ${url.search}`);

    return answerList(url, messages, maxPageSize);
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerRequest });

  return {
    origin: `http://127.0.0.1:${String(site.port)}`,
    account: ACCOUNT,
    number: NUMBER,
    messages,
    requests,
    deliver: (text) => {
      const createdAtMs = text.createdAtMs ?? nowMs();

      addMessage({
        from: text.from,
        to: NUMBER,
        body: text.body,
        direction: 'inbound',
        createdAtMs,
        sentAtMs: text.sentAtMs ?? createdAtMs,
      });
    },
    answers,
    stop: () => site.stop(true),
  };
}

function answerError(status: number, message: string): Response {
  return Response.json({ code: status === 400 ? 21_211 : status, message, status }, { status });
}

function toWire(message: HeldMessage) {
  return {
    sid: message.sid,
    from: message.from,
    to: message.to,
    body: message.body,
    direction: message.direction,
    status: message.sentAtMs === null ? 'queued' : 'received',
    date_created: toWireTime(message.createdAtMs),
    date_sent: message.sentAtMs === null ? null : toWireTime(message.sentAtMs),
  };
}

// RFC 2822 text, in whole seconds.
function toWireTime(atMs: number): string {
  return new Date(atMs).toUTCString().replace('GMT', '+0000');
}

function answerList(url: URL, messages: readonly HeldMessage[], maxPageSize: number): Response {
  const query = url.searchParams;
  const day = query.get('DateSent>=');
  const pageSize = Math.min(Number(query.get('PageSize') ?? 50), maxPageSize);
  const page = Number(query.get('Page') ?? 0);

  // A message with no sent time comes first, and a filter on the sent time leaves it out.
  const found = messages
    .filter(
      (message) =>
        (query.get('To') ?? message.to) === message.to &&
        (query.get('From') ?? message.from) === message.from &&
        (day === null || (message.sentAtMs !== null && message.sentAtMs >= Date.parse(day))),
    )
    .toSorted((left, right) => toOrder(right) - toOrder(left));

  const next = new URLSearchParams(query);

  next.set('Page', String(page + 1));

  return Response.json({
    messages: found.slice(page * pageSize, (page + 1) * pageSize).map((message) => toWire(message)),
    next_page_uri:
      found.length > (page + 1) * pageSize ? `${url.pathname}?${next.toString()}` : null,
  });
}

function toOrder(message: HeldMessage): number {
  return message.sentAtMs ?? Number.MAX_SAFE_INTEGER;
}
