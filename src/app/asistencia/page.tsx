import { PinLogin } from "@/components/pin-login";
import { gymIdPattern, qrKeyPattern } from "@/lib/access";
import { RequestError } from "@/server/errors";
import { requireQr } from "@/server/gyms";

export const metadata = { title: "Asistencia", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ gym?: string | string[]; qr?: string | string[] }> }) {
  const { gym, qr } = await searchParams;
  if (typeof gym !== "string" || !gymIdPattern.test(gym) || typeof qr !== "string" || !qrKeyPattern.test(qr)) {
    return <main className="pin-login"><p>Este QR no es válido. Pedí el código actualizado en recepción.</p></main>;
  }
  try { await requireQr(gym, qr); }
  catch (error) {
    if (!(error instanceof RequestError) || error.status !== 403) throw error;
    return <main className="pin-login"><p>Este QR ya no está vigente. Pedí el código actualizado en recepción.</p></main>;
  }
  return <PinLogin gymId={gym} qrKey={qr} />;
}
