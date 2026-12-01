# The render image: Bun, headless Chromium and the render guest bundled into one file beside
# Playwright's own package. The guest opens the layout files that the server sends as a page, takes
# its picture and exits, and the sandbox that runs it has no network. Build it into impd from the
# repo root. impd refuses a FROM that names its image with a variable, so each FROM writes out the
# Bun version in .bun-version.
#
# Only the headless shell is installed, because the guest never opens a window. The apt packages
# are the lists that Playwright 1.65.1 names for Chromium on Debian 13, without xvfb. The image does
# not use `install --with-deps`, which adds the Mesa software renderer (libLLVM, libgallium and
# libz3, about 50 MB compressed): Chromium paints with its own SwiftShader. libgbm1 depends on Mesa,
# so the same layer purges its packages after apt installs them, with dpkg's dependency check off.
# The apt packages have no version pin: each build installs what the distro's mirror holds then,
# and the image's size budget catches a build that grows.

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4 AS build
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build guests/render/src/main.ts --target bun --external playwright-core --outfile /out/render.js \
  && cp -rL guests/render/node_modules/playwright-core /out/playwright-core

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY --from=build /out/playwright-core /app/node_modules/playwright-core
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
    fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 xfonts-scalable fonts-liberation fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
  && dpkg --purge --force-depends libglx-mesa0 libgl1-mesa-dri mesa-libgallium libllvm19 libz3-4 \
  && bun /app/node_modules/playwright-core/cli.js install chromium-headless-shell \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /opt/browsers
COPY --from=build /out/render.js /app/render.js
USER bun
ENTRYPOINT ["/usr/local/bin/bun", "/app/render.js"]
