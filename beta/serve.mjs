import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

if (process.argv.length !== 3) throw new Error("Usage: node beta/serve.mjs PREPARED_WEB_DIRECTORY");
const directory = resolve(process.argv[2]);
const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/trashwatch.css", ["trashwatch.css", "text/css; charset=utf-8"]],
  ["/beta-config.json", ["beta-config.json", "application/json"]],
  ...["app", "authority", "authority-municipalities", "authority-regions", "browser-config",
    "p0-client", "p0-photo", "p0-sdk"].map(name => ["/" + name + ".mjs", [name + ".mjs", "text/javascript; charset=utf-8"]]),
]);
createServer(async (request, response) => {
  const match = files.get(request.url);
  if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405, {Allow:"GET, HEAD"}).end();
  if (!match) return response.writeHead(404).end();
  const [name, contentType] = match;
  const content = await readFile(join(directory, name)).catch(() => null);
  if (!content) return response.writeHead(404).end();
  response.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(self), camera=(self)",
  });
  return response.end(request.method === "HEAD" ? undefined : content);
}).listen(8000, "127.0.0.1");
