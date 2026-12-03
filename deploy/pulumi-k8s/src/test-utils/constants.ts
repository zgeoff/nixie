// every resource createNixie registers with a backup set, as `<type>::<name>`
export const nixieRegistrationKeys = [
  'heynixie:k8s:Nixie::nixie',
  'kubernetes:core/v1:Service::nixie',
  'kubernetes:apps/v1:StatefulSet::nixie',
  'kubernetes:core/v1:Service::nixie-web',
  'kubernetes:core/v1:ConfigMap::nixie-config',
  'kubernetes:core/v1:Secret::nixie-secrets',
  'kubernetes:core/v1:Secret::nixie-definitions-key',
  'kubernetes:apps/v1:Deployment::nixie-web',
  'kubernetes:core/v1:Secret::nixie-backup',
  'kubernetes:core/v1:ConfigMap::nixie-backup-script',
  'kubernetes:batch/v1:CronJob::nixie-backup',
];
