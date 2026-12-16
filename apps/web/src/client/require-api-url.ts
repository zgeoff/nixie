export function requireAPIURL(readEnv: (name: string) => string | undefined): string {
  const apiURL = readEnv('NIXIE_API_URL');

  if (apiURL === undefined || apiURL === '') {
    throw new Error('NIXIE_API_URL must name the private URL of nixie’s API');
  }

  // A slash belongs to the query or the fragment once either starts, so trim only the path's.
  const pathEnd = apiURL.search(/[?#]/u);
  const head = pathEnd === -1 ? apiURL : apiURL.slice(0, pathEnd);
  const tail = pathEnd === -1 ? '' : apiURL.slice(pathEnd);

  return `${head.replace(/\/+$/u, '')}${tail}`;
}
