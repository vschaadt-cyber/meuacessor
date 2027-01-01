/**
 * Avisos do mês corrente. `create` traz o aviso vigente mesmo que já exista aberto (mesma
 * `dedupe_key`), para o servidor atualizar o texto; inserir com ON CONFLICT DO NOTHING não repete.
 * Aviso dispensado ou resolvido não volta: cada nível avisa no máximo uma vez por mês.
 * Aviso de limite aberto que deixou de valer (gasto recuou, teto mudou) é resolvido.
 */
import { computeCategories, computeSummary } from "./forecast";
import { computeSavings } from "./savings";
import { addMonthsToMonth, dayOf, monthOf } from "./time";
import type {
  AlertLevel,
  NoticeDraft,
  NoticeState,
  PlanNotices,
} from "./types";

const LEVELS: AlertLevel[] = [70, 90, 100];

const brl = (v: number) =>
  `R$ ${v
    .toFixed(2)
    .replace(".", ",")
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

const monthLabel = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

export const planNotices: PlanNotices = (data, existing) => {
  const month = monthOf(data.today);
  const create: NoticeDraft[] = [];
  const silent: NoticeDraft[] = [];
  const resolve = new Set<string>();
  const state = new Map(existing.map((n) => [n.dedupe_key, n]));
  const isOpen = (n: NoticeState) => !n.dismissed && !n.resolved;
  const emit = (draft: NoticeDraft) => {
    const found = state.get(draft.dedupe_key);
    if (!found || isOpen(found)) create.push(draft);
  };

  const current = new Set<string>();
  const limitNotice = (
    prefix: string,
    level: AlertLevel | null,
    draft: (level: AlertLevel) => NoticeDraft,
  ) => {
    if (!level) return;
    current.add(`${prefix}:${level}`);
    // Já houve aviso de nível maior: não criar um menor depois de o gasto recuar.
    if (LEVELS.some((l) => l > level && state.has(`${prefix}:${l}`))) return;
    for (const lower of LEVELS.filter((l) => l < level)) {
      if (!state.has(`${prefix}:${lower}`)) silent.push(draft(lower));
    }
    emit(draft(level));
  };

  const summary = computeSummary(data, month);
  limitNotice(`limit:total:${month}`, summary.level, (level) => ({
    kind: "budget_limit",
    dedupe_key: `limit:total:${month}:${level}`,
    title:
      level === 100 ? "Limite do mês atingido" : `${level}% do limite do mês`,
    body: `Você gastou ${brl(summary.spent)} de ${brl(summary.limit)}.`,
    data: { month, level, spent: summary.spent, limit: summary.limit },
  }));

  for (const c of computeCategories(data, month)) {
    if (c.budget == null || c.spent <= 0) continue;
    const prefix = `limit:cat:${c.category_id}:${month}`;
    limitNotice(prefix, c.level, (level) => ({
      kind: "budget_limit",
      dedupe_key: `${prefix}:${level}`,
      title:
        level === 100
          ? `${c.label}: teto atingido`
          : `${c.label}: ${level}% do teto`,
      body: `Você gastou ${brl(c.spent)} de ${brl(c.budget!)}.`,
      data: {
        month,
        level,
        category_id: c.category_id,
        spent: c.spent,
        limit: c.budget,
      },
    }));
  }

  // Só fica aberto o nível vigente: saem níveis superados, recuos e meses passados.
  for (const n of existing) {
    if (n.kind === "budget_limit" && isOpen(n) && !current.has(n.dedupe_key))
      resolve.add(n.dedupe_key);
  }

  for (const n of existing) {
    if (
      n.kind === "save_goal" &&
      isOpen(n) &&
      !n.dedupe_key.startsWith(`save:${month}:`)
    )
      resolve.add(n.dedupe_key);
  }

  const savings = computeSavings(data, month);
  const lastSalary = savings.salary.at(-1);
  if (lastSalary) {
    const key = `save:${month}:${lastSalary.entry_id}`;
    const pending = savings.toSaveNow >= 1;
    for (const n of existing) {
      if (
        n.kind === "save_goal" &&
        isOpen(n) &&
        (!pending || n.dedupe_key !== key)
      )
        resolve.add(n.dedupe_key);
    }
    if (pending) {
      emit({
        kind: "save_goal",
        dedupe_key: key,
        title: `Guarde ${brl(savings.toSaveNow)}`,
        body: `Entraram ${brl(savings.salaryReceived)} de salário; guardado no mês: ${brl(savings.saved)} de ${brl(savings.goal)}.`,
        data: {
          month,
          entry_id: lastSalary.entry_id,
          amount: savings.toSaveNow,
        },
      });
    }
  }

  const previous = addMonthsToMonth(month, -1);
  const hasData =
    data.entries.some((e) => monthOf(e.date) === previous) ||
    data.savings.some((s) => monthOf(s.date) === previous);
  if (dayOf(data.today) <= 7 && hasData) {
    emit({
      kind: "month_close",
      dedupe_key: `close:${previous}`,
      title: `Fechamento de ${monthLabel(previous)}`,
      body: "Veja o que passou do teto, as assinaturas e onde cortar.",
      data: { month: previous },
    });
  }

  return { create, silent, resolve: [...resolve] };
};
