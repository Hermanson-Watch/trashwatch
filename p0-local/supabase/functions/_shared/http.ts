const localOrigins = new Set(["http://127.0.0.1:8000", "http://localhost:8000"]);

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function localEndpoint(handler: (request: Request) => Promise<unknown>) {
  return async (request: Request) => {
    const origin = request.headers.get("origin");
    const headers = new Headers({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Vary": "Origin",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    });
    if (origin && !localOrigins.has(origin)) {
      return new Response(null, { status: 403 });
    }
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      if (request.method !== "POST") throw new RequestError(405, "Anfrage nicht unterstützt.");
      return new Response(JSON.stringify(await handler(request)), { headers });
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 503;
      const message = error instanceof RequestError ? error.message : "Vorgang konnte nicht abgeschlossen werden.";
      return new Response(JSON.stringify({ error: message }), { status, headers });
    }
  };
}

export async function boundedBody(request: Request, limit: number) {
  if (!request.body) throw new RequestError(400, "Anfragedaten fehlen.");
  if (Number(request.headers.get("content-length")) > limit) {
    throw new RequestError(413, "Anfrage ist zu groß.");
  }
  const reader = request.body.getReader();
  const result = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return result.subarray(0, length);
      if (length + value.length > limit) {
        await reader.cancel();
        throw new RequestError(413, "Anfrage ist zu groß.");
      }
      result.set(value, length);
      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}
