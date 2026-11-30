const INPUT_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_PHOTO_BYTES = 1572864;

export function photoInputAllowed(file) {
  return INPUT_TYPES.has(file.type) && file.size > 0 && file.size <= 10485760;
}

export async function preparePhoto(file) {
  if (!photoInputAllowed(file)) throw new Error("Bitte JPG, PNG oder WebP bis 10 MB auswählen.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Das Foto konnte nicht gelesen werden.");
  }
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.68, 0.5]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob?.type === "image/jpeg" && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
    throw new Error("Das Foto konnte nicht ausreichend verkleinert werden.");
  } finally {
    bitmap.close();
  }
}
