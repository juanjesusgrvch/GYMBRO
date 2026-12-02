import { gymIdPattern } from "@/lib/access";
import { publishedBackground } from "@/server/reviews";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ gymId: string; assetId: string }> }) {
  const { gymId, assetId } = await params;
  if (!gymIdPattern.test(gymId) || !/^[a-f0-9-]{36}$/.test(assetId)) return new Response(null, { status: 404 });

  const image = await publishedBackground(gymId, assetId);
  if (!image) return new Response(null, { status: 404 });

  return new Response(new Uint8Array(image), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Length": String(image.length),
    },
  });
}
