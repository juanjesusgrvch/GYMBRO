import type { Metadata } from "next";
import { reviewHeading, type ReviewSettings } from "@/lib/reviews";
import { ReviewStars } from "./review-stars";
import "./public-review.css";

export const reviewPageMetadata: Metadata = {
  title: "Reseñas del gimnasio",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export function PublicReviewPage({ gymId, review }: { gymId: string; review: Omit<ReviewSettings, "pageUrl"> }) {
  return <main className="review-page">
    {review.backgroundUrl && <img className="review-photo" src={review.backgroundUrl} alt="" fetchPriority="high" />}
    <header className="review-header">
      <h1>{reviewHeading}</h1>
      <h2>{review.name}</h2>
    </header>
    <ReviewStars gymId={gymId} mapsUrl={review.mapsUrl} />
  </main>;
}
