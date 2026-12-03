import { redirect } from "next/navigation";

export const metadata = { title: "Entrenamiento" };

export default async function Page({ params }: { params: Promise<{ routineId: string }> }) {
  redirect(`/?rutina=${encodeURIComponent((await params).routineId)}`);
}
