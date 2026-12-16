interface LinkTarget {
  readonly origin: string;
  readonly url: `/${string}`;
}

// An oRPC link takes the origin apart from the path that every call starts with, and puts a query
// string of that path after the procedure's own path.
export function buildLinkTarget(baseURL: string): LinkTarget {
  const base = new URL(baseURL);

  const prefix = base.pathname.replaceAll(/^\/+|\/+$/gu, '');

  return {
    origin: base.origin,
    url: `/${prefix === '' ? '' : `${prefix}/`}rpc${base.search}`,
  };
}
