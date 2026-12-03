import { isGoogleMapsUrl } from "./reviews";

export const gymLinkLabels = {
  whatsapp: "WhatsApp", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", maps: "Google Maps",
} as const;
export type GymLinkKey = keyof typeof gymLinkLabels;
export type GymLinks = Partial<Record<GymLinkKey, string>>;
export const gymLinkKeys = Object.keys(gymLinkLabels) as GymLinkKey[];

const hosts = {
  whatsapp: ["wa.me", "whatsapp.com"],
  facebook: ["facebook.com", "fb.com", "fb.me"],
  instagram: ["instagram.com"],
  tiktok: ["tiktok.com"],
};

export function isGymLink(key: GymLinkKey, value: string) {
  if (key === "maps") return isGoogleMapsUrl(value);
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.port && !url.username && !url.password &&
      hosts[key].some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
}
