// Bun's slim image at the digest the nixie image pins, which the guest tests run in. Google's public
// cache of Docker Hub serves the same digest, which CI runners can pull when Docker Hub answers 429.
export const TEST_IMAGE =
  'mirror.gcr.io/oven/bun@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643';
