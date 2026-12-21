#!/bin/sh
# Match the upstream Store test runtime. Only the temporary filesystem is writable.
set -eu
make -s -C upstream/deploy/wipe-guard check-target
docker build -q -t virtual-view-deploy - <<'EOF'
FROM node:8.16.2-stretch AS unit
FROM node:22.12.0-bookworm
RUN if ! command -v systemctl; then apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends systemd; fi
COPY --from=unit /usr/local/bin/node /usr/local/bin/node8
EOF
docker run --rm --network none --read-only --tmpfs /tmp:exec \
    -v "$PWD:/src:ro" -w /src -e MGU_TEST_UNIT_NODE=/usr/local/bin/node8 \
    virtual-view-deploy node projects/Virtual-View/tests/deploy.cjs upstream "$@"
