import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Card } from "@/components/ledger/Money";
import { needsToday } from "@/core/secretary/agenda";
import { todayLocal } from "@/core/budget/time";
import { useLifeItems } from "@/hooks/useSecretary";
import { ItemRow } from "./ItemRow";

const MAX = 4;

/** Para o Início: o que é de hoje, está atrasado ou espera resposta. Sem nada, não aparece. */
export function TodayCard() {
  const { data } = useLifeItems();
  const today = todayLocal();
  const items = needsToday(data ?? [], today);
  if (items.length === 0) return null;
  return (
    <Card>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Seu dia</h2>
        <Link
          to="/secretaria"
          className="inline-flex items-center py-1 text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          {items.length > MAX ? `ver os ${items.length}` : "abrir secretária"}{" "}
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <ul className="-mx-2 mt-1 divide-y divide-slate-100">
        {items.slice(0, MAX).map((i) => (
          <ItemRow key={`${i.kind}:${i.id}`} item={i} today={today} />
        ))}
      </ul>
    </Card>
  );
}
