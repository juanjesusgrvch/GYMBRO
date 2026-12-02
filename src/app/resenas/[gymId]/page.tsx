import { notFound } from "next/navigation";
import { ReviewStars } from "@/components/review-stars";
import { gymIdPattern } from "@/lib/access";
import { reviewHeading } from "@/lib/reviews";
import { publicReview } from "@/server/reviews";
import "./review.css";

export const metadata = {
  title: "Reseñas del gimnasio",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ gymId: string }> }) {
  const { gymId } = await params;
  if (!gymIdPattern.test(gymId)) notFound();
  const review = await publicReview(gymId);
  if (!review) notFound();

  return <main className="review-page">
    {review.backgroundUrl && <img className="review-photo" src={review.backgroundUrl} alt="" fetchPriority="high" />}
    <header className="review-header">
      <h1>{reviewHeading}</h1>
      <h2>{review.name}</h2>
    </header>
    <ReviewStars mapsUrl={review.mapsUrl} />
  </main>;
}
