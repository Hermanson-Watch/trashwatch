#!/usr/bin/env bash
# Against a fresh local Wrangler runtime, using only synthetic inputs.
set -euo pipefail

origin=https://127.0.0.1:8796
request() {
  curl --noproxy '*' --insecure --max-time 5 --silent --show-error \
    --output /dev/null --write-out '%{http_code}' "$@"
}

expect() {
  local expected=$1
  shift
  local actual
  actual=$(request "$@")
  if [[ "$actual" != "$expected" ]]; then
    printf 'Expected HTTP %s, received %s\n' "$expected" "$actual" >&2
    exit 1
  fi
}

expect 303 "$origin/"
expect 200 "$origin/_auth/login"
for path in /index.html /app.mjs /trashwatch.css /beta-config.json /rest/v1/reports; do
  expect 403 "$origin$path"
done

# An incomplete form reaches the local rate-limit binding, then fails
# before contacting Supabase. Use a fresh local Wrangler process.
for expected in 403 403 403 403 403 429; do
  expect "$expected" -H "Origin: $origin" -H 'CF-Connecting-IP: 192.0.2.18' \
    --data 'email=synthetic%40example.test' "$origin/_auth/login"
done
printf 'Lokales HTTPS, Route- und Asset-Sperren sowie Rate-Limit geprüft.\n'
