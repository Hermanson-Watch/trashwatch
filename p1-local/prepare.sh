#!/usr/bin/env bash
# Prepare only the synthetic P1 profile. Does not connect to Supabase.
set -euo pipefail
cd "$(dirname "$0")"
cp ../p1-compat/010_access_and_media.sql supabase/migrations/20261130010001_compat.sql
mkdir -p supabase/functions/{_shared,report-media,reverse-geocode}
cp ../p0-local/supabase/functions/_shared/* supabase/functions/_shared/
sed 's/const uploadBucket = admin.storage.from("report-images")/const uploadBucket = admin.storage.from("report-images-clean-p1")/' \
  ../p0-local/supabase/functions/report-media/index.ts > supabase/functions/report-media/index.ts
sed 's/admin.rpc("p0_consume", { operation_name: "geocode", actor })/admin.rpc("consume_geocode_limit", { p_user: actor })/' \
  ../p0-local/supabase/functions/reverse-geocode/index.ts > supabase/functions/reverse-geocode/index.ts
