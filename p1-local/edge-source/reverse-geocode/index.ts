// This entry point is copied into the isolated P1 Supabase profile.
import { authenticate } from "../_shared/local.ts";
import { reverseGeocodeEndpoint } from "../_shared/geocode.ts";

Deno.serve(reverseGeocodeEndpoint({
  async authenticate(request) {
    const { admin, actor } = await authenticate(request);
    return {
      consumeLimit: async () => await admin.rpc("consume_geocode_limit", { p_user: actor }),
    };
  },
  // Synthetic response. No external provider, real coordinates or credentials.
  lookup: () => Promise.resolve("Teststraße, 90402 Nürnberg"),
}));
