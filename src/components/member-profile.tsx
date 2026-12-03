"use client";

import type { HomeData } from "@/lib/models";
import { formatWeight } from "./shared";

export function MemberProfile({ user }: { user: HomeData["user"] }) {
  return <section className="admin-panel" aria-labelledby="member-profile-heading">
    <div>
      <h2 id="member-profile-heading">Mi perfil</h2>
      <strong>{user.name}</strong>
      <p className="muted">{user.age} años{user.currentWeight === null ? "" : ` · ${formatWeight(user.currentWeight)} kg`}</p>
    </div>
  </section>;
}
