import jpeg from "npm:jpeg-js@0.4.4";
import { authenticate, check, maintenanceAdmin } from "../_shared/local.ts";
import { boundedBody, localEndpoint, RequestError } from "../_shared/http.ts";
import { cleanJpeg, PHOTO_LIMIT } from "../_shared/photo.mjs";

Deno.serve(localEndpoint(async (request) => {
  const params = new URL(request.url).searchParams;
  const action = params.get("action");
  const maintenance = action === "sweep";
  const session = maintenance ? null : await authenticate(request);
  const admin = session?.admin ?? await maintenanceAdmin(request);
  const uploadBucket = admin.storage.from("report-images");

  async function finishDeletion(actor: string, id: string) {
    for (let batch = 0; batch < 10; batch++) {
      const paths = await admin.rpc("p0_photo_paths", { actor, target: id });
      check(paths.error);
      const objects: { bucket_id: string; object_name: string }[] = paths.data;
      if (!objects.length) break;
      const buckets = ["report-images", "report-images-clean-p1"];
      if (objects.some(object => !buckets.includes(object.bucket_id))) {
        throw new RequestError(503, "Unbekannter Fotospeicher.");
      }
      for (const bucketId of buckets) {
        const names = objects.filter(object => object.bucket_id === bucketId).map(object => object.object_name);
        if (!names.length) continue;
        const removed = await admin.storage.from(bucketId).remove(names);
        if (removed.error) throw new RequestError(503, "Fotolöschung wird erneut versucht.");
      }
    }
    check((await admin.rpc("p0_finish_delete", { actor, target: id })).error);
  }

  if (maintenance || action === "resume") {
    let query = admin.from("reports").select("id,user_id")
      .not("deleting_at", "is", null).order("deleting_at").limit(10);
    if (session) query = query.eq("user_id", session.actor);
    const queued = await query;
    check(queued.error);
    let failed = false;
    for (const row of queued.data ?? []) {
      try { await finishDeletion(row.user_id, String(row.id)); }
      catch { failed = true; }
    }
    if (maintenance) check((await admin.rpc("p0_prune_usage")).error);
    if (failed) throw new RequestError(503, "Offene Löschungen werden erneut versucht.");
    return { ok: true, completed: queued.data?.length ?? 0 };
  }

  if (!session) throw new RequestError(401, "Gastsitzung erforderlich.");
  const { actor } = session;

  const id = params.get("id") ?? "";
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new RequestError(400, "Ungültige Meldungsnummer.");
  }

  if (action === "delete") {
    check((await admin.rpc("p0_begin_delete", { actor, target: id })).error);
    const queued = await admin.from("reports").select("id").eq("id", id)
      .eq("user_id", actor).not("deleting_at", "is", null).maybeSingle();
    check(queued.error);
    if (queued.data) await finishDeletion(actor, id);
    // Identical response for already removed and inaccessible reports.
    return { ok: true };
  }

  if (action !== "upload") throw new RequestError(400, "Unbekannter Vorgang.");
  const owned = await admin.from("reports").select("id").eq("id", id)
    .eq("user_id", actor).is("deleting_at", null).maybeSingle();
  check(owned.error);
  if (!owned.data) throw new RequestError(404, "Meldung nicht verfügbar.");
  if (request.headers.get("content-type") !== "image/jpeg") {
    throw new RequestError(415, "Das Foto muss als JPEG übertragen werden.");
  }

  check((await admin.rpc("p0_consume", { operation_name: "upload", actor })).error);
  const bytes = await boundedBody(request, PHOTO_LIMIT);
  let clean: Uint8Array;
  try {
    clean = cleanJpeg(bytes, jpeg);
  } catch {
    throw new RequestError(422, "Das Foto konnte nicht gelesen werden.");
  }
  if (clean.length > PHOTO_LIMIT) throw new RequestError(413, "Das Foto ist zu groß.");
  const object = actor + "/" + id + "/photo.jpg";
  const stored = await uploadBucket.upload(object, clean, { upsert: true, contentType: "image/jpeg", cacheControl: "0" });
  if (stored.error) throw new RequestError(503, "Foto konnte nicht gespeichert werden. Bitte erneut versuchen.");
  check((await admin.rpc("p0_attach_photo", { actor, target: id })).error);
  return { ok: true };
}));
