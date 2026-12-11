import { FieldValue, type DocumentSnapshot } from "firebase-admin/firestore";
import { gymIdPattern } from "@/lib/access";
import type { HostedPrototype, PrototypeInventoryData, PrototypeKind } from "@/lib/models";
import { hostedGymproOrigin, isGoogleMapsUrl, prototypeRedirect } from "@/lib/reviews";
import { RequestError } from "./errors";
import { db } from "./firebase";
import { gymCollection } from "./gyms";
import { publicReview } from "./reviews";

export const prototypeIdPattern = /^(?:[A-Za-z0-9]{20}|[0-9a-f-]{36})$/;

function permanentUrl(gymId: string, id: string) {
  return new URL(`/p/${gymId}/${id}`, hostedGymproOrigin).href;
}

function legacyDestination(doc: DocumentSnapshot) {
  const url: unknown = doc.get("url");
  return typeof url === "string" && isGoogleMapsUrl(url) ? url : undefined;
}

function prototypeRecord(gymId: string, doc: DocumentSnapshot): HostedPrototype {
  const kind = doc.get("kind");
  return {
    id: doc.id,
    name: doc.get("name"),
    kind: kind === "nfc" || kind === "qr" ? kind : null,
    publicUrl: doc.get("publicUrl") ?? permanentUrl(gymId, doc.id),
    legacyMapsUrl: legacyDestination(doc),
    customUrl: prototypeRedirect(doc.get("customUrl")) ?? undefined,
  };
}

export async function prototypes(gymId: string): Promise<PrototypeInventoryData> {
  const [items, review] = await Promise.all([
    gymCollection(gymId, "prototypes").orderBy("name").get(),
    publicReview(gymId),
  ]);
  return { items: items.docs.filter((doc) => !doc.get("removedAt")).map((doc) => prototypeRecord(gymId, doc)), mapsUrl: review?.mapsUrl ?? null };
}

export async function savePrototype(gymId: string, input: {
  id: string; create: boolean; name: string; kind: PrototypeKind; customUrl?: string | null;
}): Promise<HostedPrototype> {
  const { id, create, name, kind } = input;
  const ref = gymCollection(gymId, "prototypes").doc(id);
  return db().runTransaction(async (tx) => {
    const saved = await tx.get(ref);
    if (saved.get("removedAt")) throw new RequestError(404, "Este prototipo fue eliminado.");
    if (create && saved.exists) return prototypeRecord(gymId, saved);
    if (!create && !saved.exists) throw new RequestError(404, "El prototipo no pertenece a este gimnasio.");
    const data = { name, kind, publicUrl: saved.get("publicUrl") ?? permanentUrl(gymId, id) };
    const customUrl = input.customUrl === undefined ? prototypeRedirect(saved.get("customUrl")) : prototypeRedirect(input.customUrl);
    if (input.customUrl && !customUrl) throw new RequestError(400, "Ingresá un enlace HTTPS de destino válido.");
    if (create) tx.create(ref, { ...data, ...(customUrl ? { customUrl } : {}) });
    else tx.update(ref, { ...data, customUrl: customUrl ?? FieldValue.delete() });
    return { id, ...data, customUrl: customUrl ?? undefined, legacyMapsUrl: legacyDestination(saved) };
  });
}

export async function removePrototype(gymId: string, id: string) {
  const ref = gymCollection(gymId, "prototypes").doc(id);
  await db().runTransaction(async (tx) => {
    const saved = await tx.get(ref);
    if (!saved.exists) throw new RequestError(404, "El prototipo no pertenece a este gimnasio.");
    if (!saved.get("removedAt")) tx.set(ref, { removedAt: FieldValue.serverTimestamp() });
  });
  return { id };
}

export async function prototypeReview(gymId: string, id: string): Promise<Awaited<ReturnType<typeof publicReview>> | { redirectUrl: string }> {
  if (!gymIdPattern.test(gymId) || !prototypeIdPattern.test(id)) return null;
  const saved = await gymCollection(gymId, "prototypes").doc(id).get();
  if (!saved.exists || saved.get("removedAt")) return null;
  const redirectUrl = prototypeRedirect(saved.get("customUrl"));
  if (redirectUrl) return { redirectUrl };

  const review = await publicReview(gymId);
  if (review) return review;

  const mapsUrl = legacyDestination(saved);
  if (!mapsUrl) return null;
  const gym = await db().collection("gyms").doc(gymId).get();
  return gym.exists ? { title: "¿Te gusta este Gym?", placeName: gym.get("name") as string, name: gym.get("name") as string, mapsUrl, backgroundUrl: null } : null;
}
