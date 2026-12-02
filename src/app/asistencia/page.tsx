import { PinLogin } from "@/components/pin-login";
import { gymIdPattern, qrKeyPattern } from "@/lib/access";

export const metadata = { title: "Asistencia", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ gym?: string | string[]; qr?: string | string[] }> }) {
  const { gym, qr } = await searchParams;
  if (typeof gym !== "string" || !gymIdPattern.test(gym) || typeof qr !== "string" || !qrKeyPattern.test(qr)) {
    return <main className="pin-login"><p>Este QR no es válido. Pedí el código actualizado en recepción.</p></main>;
  }
  return <PinLogin gymId={gym} qrKey={qr} />;
}
