import { isBoundSite } from '../binding/is-bound-site.ts';
import type { Binding } from '../types.ts';
import type { OutgoingRequest } from './find-binding-refusal.ts';

// Why the request is one that the binding's sites don't reach, by its address or its method, or null.
export function findReachRefusal(binding: Binding, request: OutgoingRequest): string | null {
  const url = request.url;
  const target = `${url.origin}${url.pathname}`;

  if (!isBoundSite(binding, url) || !isUnderPaths(url.pathname, binding.paths)) {
    return `the bound fetch refused a request to ${target}, outside the binding's origins and paths`;
  }

  if (!binding.methods.some((method) => method === request.method)) {
    return `the bound fetch refused a ${request.method} request to ${target}, a method the binding leaves out`;
  }

  return null;
}

function isUnderPaths(pathname: string, paths: readonly string[] | undefined): boolean {
  if (paths === undefined) {
    return true;
  }

  return paths.some((path) => {
    const base = path.replace(/\/+$/u, '');

    return base === '' || pathname === base || pathname.startsWith(`${base}/`);
  });
}
