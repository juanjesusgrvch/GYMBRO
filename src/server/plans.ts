import type { TrainingPlan } from "@/lib/models";
import { RequestError } from "./errors";
import { gymCollection } from "./gyms";

const defaults: TrainingPlan[] = [
  { id: "day", name: "1 día", days: 1, priceCents: null },
  { id: "week", name: "1 semana", days: 7, priceCents: null },
  { id: "half-month", name: "Medio mes", days: 15, priceCents: null },
  { id: "month", name: "1 mes", days: 30, priceCents: null },
  { id: "quarter", name: "3 meses", days: 90, priceCents: null },
  { id: "semester", name: "6 meses", days: 180, priceCents: null },
  { id: "year", name: "1 año", days: 365, priceCents: null },
  { id: "family", name: "Familiar", days: 30, priceCents: null },
];

export async function trainingPlans(gymId: string) {
  const stored = await gymCollection(gymId, "trainingPlans").get();
  const plans = new Map(defaults.map((item) => [item.id, item]));
  for (const doc of stored.docs) plans.set(doc.id, { ...doc.data(), id: doc.id } as TrainingPlan);
  return [...plans.values()];
}

export async function trainingPlan(gymId: string, id: string) {
  const saved = await gymCollection(gymId, "trainingPlans").doc(id).get();
  const plan = saved.exists ? { ...saved.data(), id } as TrainingPlan : defaults.find((item) => item.id === id);
  if (!plan) throw new RequestError(404, "No encontramos este plan.");
  return plan;
}

export async function saveTrainingPlan(gymId: string, plan: TrainingPlan) {
  await gymCollection(gymId, "trainingPlans").doc(plan.id).set(plan);
  return plan;
}
