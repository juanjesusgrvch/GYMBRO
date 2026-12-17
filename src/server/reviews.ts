import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import sharp from "sharp";
import { hostedGymproOrigin, maxReviewBackgroundBytes, reviewPath, type ReviewSettings } from "@/lib/reviews";
import type { NegativeReviewPage } from "@/lib/models";
import { RequestError } from "./errors";
import { db, storageBucket } from "./firebase";
import { gymCollection, requireGym } from "./gyms";

type Review = { title: string; placeName: string; name?: string; mapsUrl: string; backgroundId: string | null; privateCommentsToken?: string };
type ReviewInput = { title: string; placeName: string; mapsUrl: string; background?: string | null };

function reviewRef(gymId: string) {
  return gymCollection(gymId, "reviewSettings").doc("public");
}

async function ensurePrivateCommentsToken(gymId: string, gymName: string) {
  const ref = reviewRef(gymId);
  return db().runTransaction(async (tx) => {
    const record = await tx.get(ref);
    const existing = record.get("privateCommentsToken");
    if (typeof existing === "string" && existing.length > 0) return existing;
    const token = randomBytes(24).toString("base64url");
    if (record.exists) tx.update(ref, { privateCommentsToken: token });
    else tx.create(ref, { title: "¿Te gusta este Gym?", placeName: gymName, mapsUrl: "", backgroundId: null, privateCommentsToken: token });
    return token;
  });
}

function backgroundFile(gymId: string, id: string) {
  return storageBucket().file(`review-backgrounds/${gymId}/${id}.webp`);
}

export async function publicReview(gymId: string) {
  const record = await reviewRef(gymId).get();
  const review = record.data() as Review | undefined;
  if (!review) return null;
  const placeName = review.placeName ?? review.name ?? "";
  return {
    title: review.title ?? "¿Te gusta este Gym?",
    placeName,
    name: placeName,
    mapsUrl: review.mapsUrl,
    backgroundUrl: review.backgroundId ? `${reviewPath(gymId)}/fondo/${review.backgroundId}` : null,
  };
}

export async function reviewSettings(gymId: string, gymName: string): Promise<ReviewSettings & { privateCommentsUrl: string }> {
  const token = await ensurePrivateCommentsToken(gymId, gymName);
  const review = await publicReview(gymId);
  return {
    ...(review ?? { title: "¿Te gusta este Gym?", placeName: gymName, name: gymName, mapsUrl: "", backgroundUrl: null }),
    pageUrl: new URL(reviewPath(gymId), hostedGymproOrigin).toString(),
    privateCommentsUrl: new URL(`${reviewPath(gymId)}/privados/${token}`, hostedGymproOrigin).toString(),
  };
}

export async function saveReviewMaps(gymId: string, gymName: string, mapsUrl: string) {
  const ref = reviewRef(gymId);
  await db().runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (current.exists) tx.update(ref, { mapsUrl });
    else tx.create(ref, { title: "¿Te gusta este Gym?", placeName: gymName, mapsUrl, backgroundId: null } satisfies Review);
  });
  return reviewSettings(gymId, gymName);
}

export async function saveReview(gymId: string, { title, placeName, mapsUrl, background }: ReviewInput) {
  const ref = reviewRef(gymId);
  const current = await ref.get();
  const privateCommentsToken = typeof current.get("privateCommentsToken") === "string"
    ? current.get("privateCommentsToken") as string
    : randomBytes(24).toString("base64url");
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
      const persistedToken = typeof record.get("privateCommentsToken") === "string"
        ? record.get("privateCommentsToken") as string
        : privateCommentsToken;
      tx.set(ref, { title, placeName, mapsUrl, backgroundId, privateCommentsToken: persistedToken } satisfies Review);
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

export async function submitNegativeReview(gymId: string, rating: number, comment: string, fingerprint: string) {
  const now = Date.now();
  const bucket = Math.floor(now / 3_600_000);
  const key = createHash("sha256").update(`${gymId}:${bucket}:${fingerprint}`).digest("hex");
  const limits = gymCollection(gymId, "reviewFeedbackLimits");
  const limitRef = limits.doc(key);
  const feedbackRef = gymCollection(gymId, "reviewFeedback").doc();
  await db().runTransaction(async (tx) => {
    const [settings, currentLimit] = await tx.getAll(reviewRef(gymId), limitRef);
    if (!settings.exists) throw new RequestError(404, "No encontramos esta pÃ¡gina de reseÃ±as.");
    const count = Number(currentLimit.get("count") ?? 0);
    const maximum = process.env.NODE_ENV === "development" ? 20 : 3;
    if (count >= maximum) throw new RequestError(429, "Ya recibimos varios comentarios desde este dispositivo. VolvÃ© a intentar mÃ¡s tarde.");
    tx.create(feedbackRef, { rating, comment, createdAt: Timestamp.fromMillis(now) });
    tx.set(limitRef, { count: count + 1, expiresAt: Timestamp.fromMillis((bucket + 48) * 3_600_000) });
  });
  return { submitted: true };
}

export async function listNegativeReviews(gymId: string, cursor?: string): Promise<NegativeReviewPage> {
  const collection = gymCollection(gymId, "reviewFeedback");
  let query = collection.orderBy("createdAt", "desc");
  if (cursor) {
    const snapshot = await collection.doc(cursor).get();
    if (!snapshot.exists) throw new RequestError(400, "La pÃ¡gina de reseÃ±as cambiÃ³. ActualizÃ¡ e intentÃ¡ otra vez.");
    query = query.startAfter(snapshot);
  }
  const snapshot = await query.limit(21).get();
  const hasNext = snapshot.docs.length > 20;
  const rows = snapshot.docs.slice(0, 20).map((doc) => {
    const createdAt = doc.get("createdAt") as Timestamp;
    return { id: doc.id, rating: Number(doc.get("rating")), comment: String(doc.get("comment")), createdAt: createdAt.toDate().toISOString() };
  });
  return { rows, nextCursor: hasNext ? rows.at(-1)?.id ?? null : null };
}

export type PrivateReviewCommentsPage = {
  page: number;
  pageCount: number;
  total: number;
  gymName: string;
  items: { id: string; stars: number; comment: string; createdAt: string }[];
};

export async function privateNegativeReviews(gymId: string, token: string, requestedPage: number): Promise<PrivateReviewCommentsPage> {
  const settings = await reviewRef(gymId).get();
  const storedToken = settings.get("privateCommentsToken");
  const expected = Buffer.from(typeof storedToken === "string" ? storedToken : "", "utf8");
  const supplied = Buffer.from(token, "utf8");
  if (expected.length === 0 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new RequestError(404, "Enlace inválido o vencido.");
  }

  const [gym, totalSnapshot] = await Promise.all([
    requireGym(gymId),
    gymCollection(gymId, "reviewFeedback").where("rating", "in", [1, 2, 3]).count().get(),
  ]);
  const total = totalSnapshot.data().count;
  const pageCount = Math.max(1, Math.ceil(total / 10));
  const page = Math.min(requestedPage, pageCount);
  const snapshot = await gymCollection(gymId, "reviewFeedback")
    .where("rating", "in", [1, 2, 3])
    .orderBy("createdAt", "desc")
    .offset((page - 1) * 10)
    .limit(10)
    .get();
  return {
    page, pageCount, total, gymName: gym.name,
    items: snapshot.docs.map((doc) => {
      const createdAt = doc.get("createdAt") as Timestamp;
      return {
        id: doc.id,
        stars: Number(doc.get("rating")),
        comment: String(doc.get("comment") ?? ""),
        createdAt: createdAt.toDate().toISOString(),
      };
    }),
  };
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
