import { gymLinkKeys, isGymLink, type GymLinks } from "@/lib/gym-links";
import { gymCollection } from "./gyms";
import { publicReview } from "./reviews";

function linksRef(gymId: string) {
  return gymCollection(gymId, "gymLinks").doc("public");
}

export async function gymLinks(gymId: string): Promise<GymLinks> {
  const doc = await linksRef(gymId).get();
  const configured = doc.data() as GymLinks | undefined;
  const maps = configured?.maps ?? (await publicReview(gymId))?.mapsUrl;
  const links = { ...configured, maps };
  return Object.fromEntries(gymLinkKeys.flatMap((key) => {
    const value = links[key];
    return value && isGymLink(key, value) ? [[key, value]] : [];
  }));
}

export async function saveGymLinks(gymId: string, links: Record<keyof GymLinks, string>) {
  await linksRef(gymId).set(links);
  return gymLinks(gymId);
}
