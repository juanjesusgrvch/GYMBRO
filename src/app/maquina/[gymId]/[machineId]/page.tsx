import { notFound } from "next/navigation";
import { gymIdPattern } from "@/lib/access";
import { MachinePublicPage } from "@/components/machine-public-page";
import { machinePublic } from "@/server/machines";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ gymId: string; machineId: string }> }) {
  const { gymId, machineId } = await params;
  if (!gymIdPattern.test(gymId) || !/^[A-Za-z0-9-]{1,80}$/.test(machineId)) notFound();
  const result = await machinePublic(gymId, machineId);
  if (!result) notFound();
  return <MachinePublicPage gym={result.gym} machine={{ ...result.machine, url: undefined }} exercises={result.exercises} />;
}
