import { notFound, redirect } from "next/navigation";
import { PublicReviewPage, reviewPageMetadata } from "@/components/public-review-page";
import { prototypeReview } from "@/server/prototypes";

export const metadata = reviewPageMetadata;
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ gymId: string; prototypeId: string }> }) {
  const { gymId, prototypeId } = await params;
  const review = await prototypeReview(gymId, prototypeId);
  if (!review) notFound();
  if ("redirectUrl" in review) redirect(review.redirectUrl);
  return <PublicReviewPage gymId={gymId} review={review} />;
}
