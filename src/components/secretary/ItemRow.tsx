import {
  Bell,
  CalendarClock,
  Check,
  MessageCircle,
  Trash2,
  X,
} from "lucide-react";
import type { LifeItem } from "@/core/secretary/agenda";
import { dayDiff } from "@/core/budget/time";
import { useLifeMutations } from "@/hooks/useSecretary";
import { cn } from "@/lib/utils";

function when(item: LifeItem, today: string): string | null {
  if (!item.due_on) return null;
  const days = dayDiff(today, item.due_on);
  const day =
    days === 0
      ? "hoje"
      : days === 1
        ? "amanhã"
        : days === -1
          ? "ontem"
          : new Date(`${item.due_on}T12:00:00`).toLocaleDateString("pt-BR", {
              weekday: "short",
              day: "2-digit",
              month: "2-digit",
            });
  return item.due_time ? `${day}, ${item.due_time}` : day;
}

/** Uma anotação. `onEdit` ausente = linha só de leitura, com o botão de concluir. */
export function ItemRow({
  item,
  today,
  onEdit,
}: {
  item: LifeItem;
  today: string;
  onEdit?: () => void;
}) {
  const { close } = useLifeMutations();
  const reminder = item.kind === "lembrete";
  const meeting = item.kind === "compromisso";
  const late = item.due_on != null && item.due_on < today;
  const date = when(item, today);
  const text = (
    <>
      <span className="block text-sm font-medium leading-snug text-slate-900 [overflow-wrap:anywhere]">
        {item.title}
      </span>
      {item.detail && (
        <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600 [overflow-wrap:anywhere]">
          {item.detail}
        </span>
      )}
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
        {date && (
          <span
            className={cn(
              "inline-flex items-center gap-1",
              late && "font-medium text-rose-600",
            )}
          >
            {reminder ? (
              <Bell className="h-3 w-3" />
            ) : (
              meeting && <CalendarClock className="h-3 w-3" />
            )}
            {date}
          </span>
        )}
        {item.person && <span>{item.person}</span>}
        {item.area === "trabalho" && <span>Trabalho</span>}
        {item.origin === "whatsapp" && (
          <span className="inline-flex items-center gap-1">
            <MessageCircle className="h-3 w-3" /> do WhatsApp
          </span>
        )}
      </span>
    </>
  );
  return (
    <li className="flex items-start gap-1 py-1.5">
      <button
        type="button"
        aria-label={`${reminder ? "Remover lembrete" : "Marcar como feito"}: ${item.title}`}
        disabled={close.isPending}
        onClick={() => {
          // Lembrete é excluído de vez: confirma antes.
          if (!reminder || confirm(`Excluir o lembrete "${item.title}"?`))
            close.mutate({ item, status: "done" });
        }}
        className="group flex h-11 w-11 shrink-0 items-center justify-center disabled:opacity-50"
      >
        {reminder ? (
          <Trash2 className="h-4 w-4 text-slate-400 group-hover:text-rose-600" />
        ) : (
          <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-slate-300 text-transparent transition group-hover:border-emerald-600 group-hover:text-emerald-600">
            <Check className="h-3.5 w-3.5" />
          </span>
        )}
      </button>
      {onEdit && !reminder ? (
        <button
          type="button"
          onClick={onEdit}
          className="min-h-11 min-w-0 flex-1 py-1.5 text-left"
        >
          {text}
        </button>
      ) : (
        <div className="min-h-11 min-w-0 flex-1 py-1.5">{text}</div>
      )}
      {onEdit && !reminder && (
        <button
          type="button"
          aria-label={`Descartar: ${item.title}`}
          disabled={close.isPending}
          onClick={() => close.mutate({ item, status: "dismissed" })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}
