#!/usr/bin/env bash
# Copy the secret-free Pages app into relay/site/.
set -euo pipefail
cd "$(dirname "$0")/.."
P=$(cat .sitepath)
mkdir -p relay/site
# no rsync on the box
rm -rf relay/site/*
cp -a "docs/$P/." relay/site/
echo "relay/site updated from docs/$P"
