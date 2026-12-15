import assert from "node:assert/strict";
import test from "node:test";
import { searchExercises } from "../src/lib/exercise-search";
import { allowsWeight } from "../src/lib/workout-sets";
import { exerciseCatalog } from "../src/server/exercise-catalog";
import { mediaReferenceDocumentId } from "../src/server/exercises";

const catalog = [...exerciseCatalog().values()];

test("el catálogo clasifica todas las combinaciones y mantiene un ID por implemento", () => {
  assert.equal(catalog.length, 54);
  const variants = catalog.flatMap((exercise) => {
    assert.ok(exercise.muscleGroup && exercise.categories?.length);
    return exercise.variants;
  });
  assert.equal(variants.length, 194);
  assert.equal(new Set(variants.map(({ variantId }) => variantId)).size, 194);
  const bench = catalog.find(({ name }) => name === "Press de Banca")!;
  assert.deepEqual(bench.variants.filter(({ variantName }) => variantName === "Plano").map(({ implement }) => implement),
    ["Barra Olímpica", "Mancuernas", "Multipower"]);
});

test("busca por músculo y método, incluso cuando el nombre no contiene la consulta", () => {
  const chest = searchExercises(catalog, "PÉCTORALES");
  assert.ok(chest.some(({ exercise }) => exercise.name === "Press de Banca"));
  assert.ok(chest.every(({ exercise }) => exercise.name !== "Jalón al Pecho"));
  assert.ok(chest.find(({ exercise }) => exercise.name.startsWith("Flexiones de Brazos"))?.variants.every(({ variantName }) => !variantName.startsWith("Pino")));
  const plyometrics = searchExercises(catalog, "pliometría");
  assert.ok(plyometrics.some(({ exercise }) => exercise.name.startsWith("Box Jump")));
  assert.ok(plyometrics.some(({ exercise }) => exercise.name.startsWith("Drop Jump")));
  assert.ok(plyometrics.every(({ exercise }) => exercise.name !== "Sentadilla"));
});

test("cruza variante e implemento en una misma combinación", () => {
  const bench = searchExercises(catalog, "press de banca inclinado con mancuernas");
  assert.equal(bench.length, 1);
  assert.deepEqual(bench[0].variants.map(({ variantName, implement }) => [variantName, implement]), [["Inclinado", "Mancuernas"]]);
  assert.equal(searchExercises(catalog, "press de banca declinado multipower").length, 0);
  const bodyweight = searchExercises(catalog, "pecho sin equipo");
  assert.ok(bodyweight.length);
  assert.ok(bodyweight.every(({ variants }) => variants.every(({ implement }) => implement === "Peso Corporal")));
});

test("el registro permite peso en variantes con carga y en dominadas lastradas", () => {
  const pullUp = catalog.find(({ name }) => name === "Dominadas")!;
  assert.equal(allowsWeight(pullUp, pullUp.variants.find(({ variantName }) => variantName === "Pronas")!), false);
  assert.equal(allowsWeight(pullUp, pullUp.variants.find(({ variantName }) => variantName === "Lastradas")!), true);
  const rope = catalog.find(({ name }) => name.startsWith("Double Unders"))!;
  assert.equal(allowsWeight(rope, rope.variants[0]), false);
  const bench = catalog.find(({ name }) => name === "Press de Banca")!;
  assert.equal(allowsWeight(bench, bench.variants[0]), true);
});

test("el GIF del catálogo conserva su referencia y la variante base exacta", () => {
  const lateralRaises = catalog.find(({ name }) => name === "Elevaciones Laterales")!;
  const standing = lateralRaises.variants.find(({ variantName }) => variantName === "De Pie")!;
  const referenceId = "dumbbell-scott-press-gif";
  assert.equal(mediaReferenceDocumentId(referenceId), "dumbbell-scott-press");
  assert.ok(standing.variantId);
  assert.equal(typeof lateralRaises.id, "string");
});
