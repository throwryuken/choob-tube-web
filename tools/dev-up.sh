#!/usr/bin/env bash
# Local test stack (all synthetic, no provider data): fake origin :18791, site :8080, Worker (wrangler dev, proxy ON, test PIN) :8787.
set -euo pipefail
cd "$(dirname "$0")/.."; R=test/.run; mkdir -p $R
[ -f test/fixtures-out/list.m3u ] || python3 tools/gen-fixtures.py test/fixtures-out
setsid nohup python3 tools/origin.py test/fixtures-out 18791 > $R/origin.log 2>&1 & echo $! > $R/origin.pid
setsid nohup python3 -m http.server 8080 --bind 127.0.0.1 --directory docs > $R/site.log 2>&1 & echo $! > $R/site.pid
( cd /workspace/choob-tube/backend && WRANGLER_SEND_METRICS=false CI=1 setsid nohup /home/box/.local/bin/wrangler dev --local --port 8787 --ip 127.0.0.1 --inspector-port 9787 \
  --persist-to /tmp/ctw-dev-kv --var DEVICE_PIN:test-pin-0000 --var ADMIN_TOKEN:test-admin-0000 --var PROXY_ENABLED:1 --show-interactive-dev-session=false ) > $R/worker.log 2>&1 & echo $! > $R/worker.pid
for i in $(seq 60); do curl -sf http://127.0.0.1:8787/v1/health >/dev/null && break; sleep 1; done
curl -sf -X PUT -H "authorization: Bearer test-admin-0000" http://127.0.0.1:8787/v1/admin/config -d '{"m3uUrl":"http://127.0.0.1:18791/list.m3u","epgUrl":"http://127.0.0.1:18791/guide.xml"}' >/dev/null
echo "stack up: site http://127.0.0.1:8080/$(cat .sitepath)/  worker http://127.0.0.1:8787  pin test-pin-0000"
