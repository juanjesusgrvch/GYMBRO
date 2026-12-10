import sharp from "sharp";
import { storageBucket } from "./firebase";
import { gymCollection } from "./gyms";
import { RequestError } from "./errors";

export const MAX_MEMBER_PHOTO_BYTES = 30 * 1024 * 1024;

export async function saveMemberPhoto(uid: string, gymId: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > MAX_MEMBER_PHOTO_BYTES) throw new RequestError(413, "La foto debe pesar menos de 30 MB.");
  let converted: Buffer;
  try {
    const image = sharp(bytes, { limitInputPixels: 50_000_000 });
    const metadata = await image.metadata();
    if (!["jpeg", "png", "webp", "heif", "avif"].includes(metadata.format ?? "")) {
      throw new RequestError(415, "Usá una foto JPG, PNG o WebP.");
    }
    converted = await image.rotate().resize(900, 900, { fit: "inside", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(415, "No pudimos leer esa imagen. Elegí un archivo JPG, PNG o WebP.");
  }
  const path = `members/${gymId}/${uid}/profile.webp`;
  await storageBucket().file(path).save(converted, { resumable: false, metadata: { contentType: "image/webp", cacheControl: "private, max-age=300" } });
  await gymCollection(gymId, "users").doc(uid).update({ photoPath: path });
  return { photoUrl: await memberPhotoUrl(path) };
}

export async function memberPhotoUrl(path?: string | null) {
  if (!path) return null;
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
  if (emulator) {
    const bucket = storageBucket().name;
    return `http://${emulator}/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(path)}?alt=media`;
  }
  const [url] = await storageBucket().file(path).getSignedUrl({ action: "read", expires: Date.now() + 55 * 60_000 });
  return url;
}
