"use client";

/** Downscale to at most `max` px on the long edge and re-encode as JPEG (also strips EXIF/GPS). */
export async function compressImage(file: File, max = 1600, quality = 0.82): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
    throw new Error("Use a JPG, PNG or WebP photo");
  }
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("This photo format isn't supported by your browser. Try JPG.");
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  if (!blob) throw new Error("Couldn't process this photo");
  return blob;
}
