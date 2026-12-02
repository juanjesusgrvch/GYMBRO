import { TrainingScreen } from "@/components/training";

export const metadata = { title: "Entrenamiento" };

export default async function Page({ params }: { params: Promise<{ routineId: string }> }) {
  return <TrainingScreen routineId={(await params).routineId} />;
}
