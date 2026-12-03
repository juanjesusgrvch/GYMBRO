import { HomeScreen } from "@/components/home";

export default async function Page({ searchParams }: { searchParams: Promise<{ acceso?: string | string[] }> }) {
  const mode = (await searchParams).acceso === "gimnasio" ? "gym" : "default";
  return <HomeScreen key={mode} mode={mode} />;
}
