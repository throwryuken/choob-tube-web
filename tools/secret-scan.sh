#!/usr/bin/env bash
# Fails if any tracked/staged file contains the provider hosts or private key segments.
# Patterns are read at runtime from the private details file; nothing secret lives in the repo.
set -euo pipefail
DETAILS=${CT_DETAILS:-/workspace/iptv/ipt-iptv-details.txt}
[ -f "$DETAILS" ] || { echo "secret-scan: no details file, skipping"; exit 0; }
mapfile -t PATS < <(grep -oE 'https?://[^ ]+' "$DETAILS" | sed -E 's#https?://##' | tr '/' '\n' | grep -E '^.{7,}$' | grep -vE '^(Default|@top|<id>)$' | sort -u)
# v0.4.2: the preloaded source links too (git-ignored local-secrets-sources.properties)
SRC=${CT_SOURCES:-/workspace/choob-tube/local-secrets-sources.properties}
if [ -f "$SRC" ]; then
  mapfile -t -O "${#PATS[@]}" PATS < <(grep -oE 'https?://[^ ]+' "$SRC" | sed -E 's#https?://##' | tr '/' '\n' | grep -E '^.{7,}$' | grep -vE '^(Default|BAKED_EXISTING)$' | sort -u)
  mapfile -t PATS < <(printf '%s\n' "${PATS[@]}" | sort -u)
fi
# CHOOB TUBE WEB: also the backend PIN/admin token values (never printed)
BS=${CT_BACKEND_SECRETS:-/workspace/choob-tube-data/backend-secrets.txt}
if [ -f "$BS" ]; then mapfile -t -O "${#PATS[@]}" PATS < <(grep -E '^[A-Z_]+=' "$BS" | cut -d= -f2- | grep -E '^.{4,}$'); fi
# Page-access PIN (git-ignored local files only; never committed)
for PP in "${CT_PAGE_PIN:-/workspace/choob-tube-data/page-pin.txt}" "$(git rev-parse --show-toplevel)/.local/page-pin.txt"; do
  if [ -f "$PP" ]; then mapfile -t -O "${#PATS[@]}" PATS < <(tr -d '\r' < "$PP" | grep -E '^.{4,}$' | grep -v '^#'); fi
done
args=(); for p in "${PATS[@]}"; do args+=(-e "$p"); done
if git grep -n -I -F --cached "${args[@]}" >/dev/null 2>&1; then
  echo "secret-scan: FAILED - provider URL material found in:"; git grep -l -I -F --cached "${args[@]}" | sort -u; exit 1
fi
echo "secret-scan: clean (${#PATS[@]} patterns)"
