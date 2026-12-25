import type { Resource } from '@pulumi/pulumi';

export function readURN(resource: Resource): Promise<string> {
  return new Promise((resolve) => {
    resource.urn.apply(resolve);
  });
}
