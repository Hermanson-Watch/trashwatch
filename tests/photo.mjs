import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import { cleanJpeg, PHOTO_LIMIT } from "../p0-local/supabase/functions/_shared/photo.mjs";

const require = createRequire(new URL("../p0-local/package.json", import.meta.url));
const jpeg = require("jpeg-js");

test("Server-Bildprüfung dekodiert und entfernt EXIF", async () => {
  const file = Buffer.from((await readFile(new URL("./photo.base64", import.meta.url), "utf8")).trim(), "base64");
  assert.ok(file.includes(Buffer.from("Exif\0\0")));
  const clean = Buffer.from(cleanJpeg(file, jpeg));
  assert.ok(clean.length <= PHOTO_LIMIT);
  assert.equal(clean.includes(Buffer.from("Exif\0\0")), false);
  const { width, height } = jpeg.decode(clean);
  assert.deepEqual([width, height], [4, 4]);
  assert.throws(() => cleanJpeg(Buffer.from("kein Bild"), jpeg));
  const longImage = jpeg.encode({ data: Buffer.alloc(1601 * 4), width: 1601, height: 1 }).data;
  assert.throws(() => cleanJpeg(longImage, jpeg), /Bildabmessungen/);
});
