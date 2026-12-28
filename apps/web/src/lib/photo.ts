/** A picture the student picked, small enough to send: a JPEG data URL. */
export async function shrinkPhoto(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) throw new Error("This picture could not be opened. Save it as JPG or PNG and try again.");
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}
