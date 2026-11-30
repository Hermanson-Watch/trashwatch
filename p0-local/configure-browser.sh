#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
local_status="$(supabase status -o json)"
printf '%s' "$local_status" | node --input-type=module -e '
  import { readFileSync, writeFileSync } from "node:fs";
  import { validateP0Config } from "../p0-client.mjs";
  const status = JSON.parse(readFileSync(0, "utf8"));
  const config = validateP0Config({url: status.API_URL, publicKey: status.PUBLISHABLE_KEY || status.ANON_KEY});
  writeFileSync("../p0-config.json", JSON.stringify(config) + "\n", {mode: 0o600});
'
sdk_source="$(mktemp)"
trap 'rm -f "$sdk_source"' EXIT
printf 'export { createClient } from "@supabase/supabase-js";\n' > "$sdk_source"
./node_modules/.bin/esbuild --bundle --format=esm --platform=browser --sourcefile=p0-sdk.js \
  --outfile=../p0-sdk.mjs < "$sdk_source"
