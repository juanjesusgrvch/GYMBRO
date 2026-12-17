import type { Metadata } from "next";
import { PrivateReviewComments } from "@/components/private-review-comments";

export const metadata: Metadata = {
  title: "Comentarios privados del gimnasio",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function PrivateReviewsPage({ params }: { params: Promise<{ gymId: string; token: string }> }) {
  const { gymId, token } = await params;
  return <main className="min-h-screen bg-zinc-950 px-4 py-10 text-zinc-100 sm:px-6">
    <PrivateReviewComments gymId={gymId} token={token} />
  </main>;
}
