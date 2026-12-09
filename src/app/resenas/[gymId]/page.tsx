import { notFound } from "next/navigation";
import { PublicReviewPage, reviewPageMetadata } from "@/components/public-review-page";
import { gymIdPattern } from "@/lib/access";
import { publicReview } from "@/server/reviews";
export const metadata = reviewPageMetadata;

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ gymId: string }> }) {
  const { gymId } = await params;
  if (!gymIdPattern.test(gymId)) notFound();
  const review = await publicReview(gymId);
  if (!review) notFound();

  return <PublicReviewPage gymId={gymId} review={review} />;
}
