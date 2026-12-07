export async function hmacHex(secret, value) {
  if (typeof secret !== "string" || secret.length < 32) throw new Error("Missing beta secret");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name:"HMAC", hash:"SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export const canonicalEmail = email => email.trim().toLowerCase();

// A tester's password is only usable at the rate-limited gateway. Supabase
// stores a separate, account-bound password derived with a server-only key.
export async function upstreamPassword(secret, email, password) {
  return hmacHex(secret, JSON.stringify(["trashwatch-beta-auth-v1", canonicalEmail(email), password]));
}
