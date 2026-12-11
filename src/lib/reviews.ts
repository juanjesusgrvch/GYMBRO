export const reviewHeading = "¿Te gusta este Gym?";
export const hostedGymproOrigin = "https://gymbro--gympro-ce7eb.us-east4.hosted.app";
export const maxReviewSourceBytes = 30 * 1024 * 1024;
export const maxReviewBackgroundBytes = 900 * 1024;
export const maxReviewBackgroundBase64 = Math.ceil(maxReviewBackgroundBytes / 3) * 4;

export interface ReviewSettings {
  title: string;
  placeName: string;
  name: string;
  mapsUrl: string;
  backgroundUrl: string | null;
  pageUrl: string;
}

export function isGoogleMapsUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const { hostname, pathname } = url;
  if (hostname === "maps.app.goo.gl" || hostname === "g.page" || hostname === "share.google") return pathname.length > 1;
  if (hostname === "goo.gl") return pathname.startsWith("/maps/");
  if (hostname === "search.google.com") return pathname === "/local/writereview" && Boolean(url.searchParams.get("placeid"));
  if (hostname === "maps.google.com" || hostname === "maps.google.com.ar") return pathname === "/" || /^\/maps(?:\/|$)/.test(pathname);
  return /^(www\.)?google\.com(\.ar)?$/.test(hostname) && /^\/maps(?:\/|$)/.test(pathname);
}

export function reviewPath(gymId: string) {
  return `/resenas/${gymId}`;
}

export function prototypeRedirect(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.origin === hostedGymproOrigin && url.pathname.startsWith("/p/")) return null;
    return url.href;
  } catch {
    return null;
  }
}
