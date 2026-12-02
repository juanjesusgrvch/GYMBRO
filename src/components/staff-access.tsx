"use client";

import { createContext, useCallback, useContext } from "react";
import { defaultGymId } from "@/lib/access";
import { api } from "@/lib/api";

export const StaffGym = createContext(defaultGymId);

export function useStaffApi() {
  const gymId = useContext(StaffGym);
  return useCallback(<T,>(action: string, body?: object) => api<T>(action, body, gymId), [gymId]);
}
