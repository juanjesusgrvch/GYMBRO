"use client";

import { useEffect, useState } from "react";
import { errorMessage, type api as request } from "@/lib/api";
import type { AdminData, WorkoutHistoryPage } from "@/lib/models";
import { localDate } from "./dashboard-fields";
import { RoutineMemberPicker } from "./routine-pickers";
import { Loading, Notice } from "./shared";
import { WorkoutRecordDialog } from "./workout-record";

export function Pager({ page, pageCount, change }: { page: number; pageCount: number; change: (page: number) => void }) {
  if (pageCount <= 1) return null;
  return <nav className="staff-key-actions" aria-label="Paginación">
    <button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => change(page - 1)}>Anterior</button>
    <span>Página {page} de {pageCount}</span>
    <button className="button button-secondary" type="button" disabled={page >= pageCount} onClick={() => change(page + 1)}>Siguiente</button>
  </nav>;
}

export function useWorkoutHistory(api: typeof request, uid: string, staff: boolean, page: number, revision: number,
  exerciseId?: string, variantId?: string) {
  const [result, setResult] = useState<WorkoutHistoryPage>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError("");
    if (uid) void api<WorkoutHistoryPage>(staff ? "staff-workout-history" : "workout-history", {
      uid: staff ? uid : undefined, page, exerciseId, variantId,
    }).then((data) => { if (current) setResult(data); })
      .catch((reason) => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [api, exerciseId, page, revision, staff, uid, variantId]);
  return { result, error };
}

export function RoutineHistory({ api, memberId, users, revision }: {
  api: typeof request; memberId?: string; users: AdminData["users"]; revision: number;
}) {
  const [uid, setUid] = useState(memberId ?? "");
  const [page, setPage] = useState(1);
  const [record, setRecord] = useState("");
  const [refresh, setRefresh] = useState(0);
  const { result, error } = useWorkoutHistory(api, uid, !memberId, page, revision + refresh);
  return <section className="admin-panel editor">
    <h2>Registro de entrenamientos</h2>
    {!memberId && <RoutineMemberPicker api={api} users={users} value={uid} onChange={(id) => { setUid(id); setPage(1); }} />}
    {error && <Notice>{error}</Notice>}
    {uid && !result && !error && <Loading />}
    {result && (result.rows.length ? <>
      <ul className="workout-record-list">{result.rows.map((row) => <li key={row.id}>
        <div><strong>{row.routineName}</strong><p className="muted">{localDate.format(new Date(row.date))}</p></div>
        <button className="button button-secondary" type="button" onClick={() => setRecord(row.id)}>Ver registro</button>
      </li>)}</ul>
      <Pager page={result.page} pageCount={result.pageCount} change={setPage} />
    </> : <p className="muted">Todavía no hay entrenamientos guardados.</p>)}
    {record && <WorkoutRecordDialog key={record} api={api} record={record} staffUid={memberId ? undefined : uid}
      close={() => setRecord("")} saved={() => setRefresh((value) => value + 1)} />}
  </section>;
}
