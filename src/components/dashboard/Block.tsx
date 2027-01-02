import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

/** Bloco do Início: título com um atalho ao lado e uma lista embaixo. Os filhos são <li>. */
export function Block({ title, to, action, children }: { title: string; to: string; action: string; children: ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
        <Link to={to} className="inline-flex h-11 items-center text-sm font-medium text-slate-600">
          {action}
        </Link>
      </div>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white">{children}</ul>
    </section>
  );
}
