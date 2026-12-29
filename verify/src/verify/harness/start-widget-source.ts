export function startWidgetSource() {
  let temperature = 20;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/status': { GET: () => Response.json({ temperature: temperature++ }) },
    },
    fetch: answerMissing,
  });

  return {
    origin: server.url.origin,
    url: new URL('/status', server.url).href,
    stop: () => server.stop(true),
  };
}

function answerMissing(): Response {
  return new Response(null, { status: 404 });
}
