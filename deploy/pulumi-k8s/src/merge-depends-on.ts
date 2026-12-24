import type { CustomResourceOptions, Input, Resource } from '@pulumi/pulumi';
import invariant from 'tiny-invariant';

type DependsOn = NonNullable<CustomResourceOptions['dependsOn']>;

// What a resource waits for: its own, and what the caller gave.
export function mergeDependsOn(
  own: DependsOn,
  caller: CustomResourceOptions['dependsOn'],
): DependsOn {
  return caller === undefined ? own : [...toEntries(own), ...toEntries(caller)];
}

function toEntries(dependsOn: DependsOn): Input<Resource>[] {
  if (Array.isArray(dependsOn)) {
    return dependsOn;
  }

  // an Output or a Promise of a list is one entry here, and Pulumi flattens it
  invariant(isEntry(dependsOn), 'dependsOn is a list or an entry');

  return [dependsOn];
}

function isEntry(dependsOn: DependsOn): dependsOn is Input<Resource> {
  return !Array.isArray(dependsOn);
}
