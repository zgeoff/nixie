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
# Each apt package has an exact version, so a rebuild installs the same libraries and fonts.

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643 AS build
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build guests/render/src/main.ts --target bun --external playwright-core --outfile /out/render.js \
  && cp -rL guests/render/node_modules/playwright-core /out/playwright-core

FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY --from=build /out/playwright-core /app/node_modules/playwright-core
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    libasound2t64=1.2.14-1+deb13u1 \
    libatk-bridge2.0-0t64=2.56.2-1+deb13u2 \
    libatk1.0-0t64=2.56.2-1+deb13u2 \
    libatspi2.0-0t64=2.56.2-1+deb13u2 \
    libcairo2=1.18.4-1+b1 \
    libcups2t64=2.4.10-3+deb13u2 \
    libdbus-1-3=1.16.2-2 \
    libdrm2=2.4.124-2 \
    libgbm1=25.0.7-2+deb13u1 \
    libglib2.0-0t64=2.84.4-3~deb13u5 \
    libnspr4=2:4.36-1 \
    libnss3=2:3.110-1+deb13u5 \
    libpango-1.0-0=1.56.3-1 \
    libx11-6=2:1.8.12-1 \
    libxcb1=1.17.0-2+b1 \
    libxcomposite1=1:0.4.6-1 \
    libxdamage1=1:1.1.6-1+b2 \
    libxext6=2:1.3.4-1+b3 \
    libxfixes3=1:6.0.0-2+b4 \
    libxkbcommon0=1.7.0-2 \
    libxrandr2=2:1.5.4-1+b3 \
    fonts-noto-color-emoji=2.051-0+deb13u1 \
    fonts-unifont=1:15.1.01-1 \
    libfontconfig1=2.15.0-2.3 \
    libfreetype6=2.13.3+dfsg-1+deb13u2 \
    xfonts-scalable=1:1.0.3-1.3 \
    fonts-liberation=1:2.1.5-3 \
    fonts-ipafont-gothic=00303-23 \
    fonts-wqy-zenhei=0.9.45-8 \
    fonts-tlwg-loma-otf=1:0.7.3-1 \
    fonts-freefont-ttf=20211204+svn4273-2 \
  && dpkg --purge --force-depends libglx-mesa0 libgl1-mesa-dri mesa-libgallium libllvm19 libz3-4 \
  && bun /app/node_modules/playwright-core/cli.js install chromium-headless-shell \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /opt/browsers
COPY --from=build /out/render.js /app/render.js
USER bun
ENTRYPOINT ["/usr/local/bin/bun", "/app/render.js"]
