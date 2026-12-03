import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { hostedGymproOrigin, maxReviewBackgroundBytes, reviewPath, type ReviewSettings } from "@/lib/reviews";
import { RequestError } from "./errors";
import { db, storageBucket } from "./firebase";
import { gymCollection } from "./gyms";

type Review = { name: string; mapsUrl: string; backgroundId: string | null };
type ReviewInput = { name: string; mapsUrl: string; background?: string | null };

function reviewRef(gymId: string) {
  return gymCollection(gymId, "reviewSettings").doc("public");
}

function backgroundFile(gymId: string, id: string) {
  return storageBucket().file(`review-backgrounds/${gymId}/${id}.webp`);
}

export async function publicReview(gymId: string) {
  const record = await reviewRef(gymId).get();
  const review = record.data() as Review | undefined;
  if (!review) return null;
  return {
    name: review.name,
    mapsUrl: review.mapsUrl,
    backgroundUrl: review.backgroundId ? `${reviewPath(gymId)}/fondo/${review.backgroundId}` : null,
  };
}

export async function reviewSettings(gymId: string, gymName: string): Promise<ReviewSettings> {
  const review = await publicReview(gymId);
  return {
    ...(review ?? { name: gymName, mapsUrl: "", backgroundUrl: null }),
    pageUrl: new URL(reviewPath(gymId), hostedGymproOrigin).toString(),
  };
}

export async function saveReviewMaps(gymId: string, gymName: string, mapsUrl: string) {
  const ref = reviewRef(gymId);
  await db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.exists) tx.update(ref, { mapsUrl });
    else tx.create(ref, { name: gymName, mapsUrl, backgroundId: null } satisfies Review);
  });
  return reviewSettings(gymId, gymName);
}

export async function saveReview(gymId: string, { name, mapsUrl, background }: ReviewInput) {
  const ref = reviewRef(gymId);
  const newId = typeof background === "string" ? randomUUID() : null;
  if (newId && typeof background === "string") {
    const image = await reviewBackground(background);
    await backgroundFile(gymId, newId).save(image, {
      resumable: false,
      metadata: { contentType: "image/webp" },
    });
  }

  let oldId: string | null;
  try {
    oldId = await db().runTransaction(async (tx) => {
      const record = await tx.get(ref);
      const previous = (record.get("backgroundId") as string | undefined) ?? null;
      const backgroundId = background === undefined ? previous : newId;
      tx.set(ref, { name, mapsUrl, backgroundId } satisfies Review);
      return previous;
    });
  } catch (error) {
    if (newId) {
      // If Firestore reports an uncertain commit, keep an image still referenced by the page.
      await ref.get().then(async (record) => {
        if (record.get("backgroundId") !== newId) await backgroundFile(gymId, newId).delete({ ignoreNotFound: true });
      }).catch(() => {});
    }
    throw error;
  }

  if (background !== undefined && oldId && oldId !== newId) {
    await backgroundFile(gymId, oldId).delete({ ignoreNotFound: true }).catch((error) => {
      console.warn("No se pudo limpiar un fondo de reseñas reemplazado.", error);
    });
  }
}

export async function reviewBackground(base64: string) {
  const image = Buffer.from(base64, "base64");
  if (!image.length || image.length > maxReviewBackgroundBytes || image.toString("base64") !== base64) {
    throw new RequestError(400, "Elegí una imagen de fondo válida.");
  }
  try {
    const source = sharp(image, { limitInputPixels: 4_000_000 });
    const { format, width, height, pages } = await source.metadata();
    if ((format !== "webp" && format !== "jpeg") || !width || !height || (pages && pages !== 1) || height <= width) {
      throw new RequestError(400, "Elegí una imagen vertical para el fondo.");
    }
    const optimized = await source.resize({ width: 1080, height: 1920, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 76 }).toBuffer();
    if (optimized.length > maxReviewBackgroundBytes) throw new RequestError(400, "Probá una imagen de fondo más liviana.");
    return optimized;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "No pudimos leer la imagen. Probá con otro archivo.");
  }
}

export async function publishedBackground(gymId: string, assetId: string) {
  const record = await reviewRef(gymId).get();
  if (record.get("backgroundId") !== assetId) return null;
  try {
    const [image] = await backgroundFile(gymId, assetId).download();
    return image;
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === 404) return null;
    throw error;
  }
}
