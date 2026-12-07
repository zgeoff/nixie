import { createModels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';

// Shows what each provider sends when its model's base URL points at a local server and its key is
// a placeholder, as a guest behind a credential broker would run it. The server answers 500, so no
// model is called.
const requests: { path: string; headers: Record<string, string>; body: unknown }[] = [];
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: answerRequest,
});

async function answerRequest(request: Request): Promise<Response> {
  requests.push({
    path: new URL(request.url).pathname,
    headers: Object.fromEntries(request.headers),
    body: await request.json().catch(() => null),
  });

  return new Response('{"error":{"type":"api_error","message":"probe"}}', { status: 500 });
}

const models = createModels();
const providers = [anthropicProvider(), openaiProvider(), openaiCodexProvider()];

for (const provider of providers) {
  models.setProvider(provider);
  const [first] = models.getModels(provider.id);

  if (first === undefined) {
    console.log(provider.id, 'has no model');
    continue;
  }

  const variants = [
    { label: provider.id, model: { ...first, baseUrl: server.url.origin } },
    {
      label: `${provider.id}, with no fallback models on the model`,
      model: {
        ...first,
        baseUrl: server.url.origin,
        compat: { ...first.compat, allowedFallbackModels: [] },
      },
    },
  ];

  for (const variant of variants) {
    await probeModel(variant.label, variant.model as typeof first);
  }
}

async function probeModel(label: string, model: Parameters<typeof models.complete>[0]): Promise<void> {
  requests.length = 0;
  const reply = await models.complete(
    model,
    {
      systemPrompt: 'You are the probe.',
      messages: [{ role: 'user', content: 'hello', timestamp: Date.now() }],
    },
    { apiKey: 'nixie-broker-placeholder', maxRetries: 0 },
  );
  const request = requests.at(-1);

  console.log(label, {
    requestsSent: requests.length,
    api: model.api,
    model: model.id,
    stopReason: reply.stopReason,
    error: reply.errorMessage?.slice(0, 80),
    path: request?.path,
    headers: request?.headers,
    bodyKeys: request?.body === null || request === undefined ? null : Object.keys(request.body as object),
    system: (request?.body as { system?: unknown; instructions?: unknown } | null)?.system ??
      (request?.body as { instructions?: unknown } | null)?.instructions,
  });
}

await server.stop(true);
process.exit(0);
