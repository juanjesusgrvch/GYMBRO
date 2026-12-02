import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { isGoogleMapsUrl } from "../src/lib/reviews";
import { reviewBackground } from "../src/server/reviews";

test("las reseñas aceptan enlaces de Google Maps y del Perfil de Negocio", () => {
  for (const url of [
    "https://g.page/r/abc/review",
    "https://maps.app.goo.gl/demo",
    "https://www.google.com.ar/maps/place/Gym",
    "https://search.google.com/local/writereview?placeid=demo",
  ]) assert.equal(isGoogleMapsUrl(url), true, url);
  for (const url of [
    "https://g.page.example.com/r/abc/review",
    "https://www.google.com/url?q=https://example.com",
    "https://www.google.com@evil.example/maps",
    "http://maps.app.goo.gl/demo",
    "javascript:alert(1)",
  ]) assert.equal(isGoogleMapsUrl(url), false, url);
});

test("el fondo se publica como WebP vertical y se descartan imágenes inválidas", async () => {
  const make = (width: number, height: number) => sharp({ create: {
    width, height, channels: 3, background: "#243a1e",
  } }).webp().toBuffer();
  const portrait = await make(72, 128);
  const background = await reviewBackground(portrait.toString("base64"));
  const { width, height, format } = await sharp(background).metadata();
  assert.deepEqual({ width, height, format }, { width: 72, height: 128, format: "webp" });
  const landscape = await make(128, 72);
  await assert.rejects(reviewBackground(landscape.toString("base64")), /vertical/);
  await assert.rejects(reviewBackground("no-es-base64"), /válida/);
});
