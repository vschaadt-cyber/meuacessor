/** Eventos do calendário "Meu Acessor". Só montagem, sem banco nem rede. */
import { addMonthsToMonth, dateInMonth, monthOf } from "../budget/time";

export const TIME_ZONE = "America/Sao_Paulo";

export interface CalendarEvent {
  summary: string;
  description?: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  recurrence?: string[];
  reminders: {
    useDefault: false;
    overrides: { method: "popup"; minutes: number }[];
  };
  transparency: "transparent";
}

export interface DesiredEvent {
  key: string;
  month: string | null;
  body: CalendarEvent;
}

/** Aviso às 9h da véspera (900 minutos antes do início de um evento de dia inteiro). */
const DAY_BEFORE = 900;

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

function allDay(
  summary: string,
  date: string,
  remind: boolean,
  description?: string,
): CalendarEvent {
  return {
    summary,
    description,
    start: { date },
    end: { date: nextDay(date) },
    reminders: {
      useDefault: false,
      overrides: remind ? [{ method: "popup", minutes: DAY_BEFORE }] : [],
    },
    transparency: "transparent",
  };
}

export interface EventBill {
  kind: "fatura" | "recorrente";
  ref_id: string;
  description: string;
  entity: string;
  due_date: string | null;
  amount: number;
  paid: boolean;
}

export function billEvents(month: string, bills: EventBill[]): DesiredEvent[] {
  return bills
    .filter((b) => b.due_date && b.amount > 0)
    .map((b) => {
      const who = b.entity === "pessoal" ? "" : ` (${b.entity})`;
      return {
        key: `bill:${b.kind}:${b.ref_id}:${month}`,
        month,
        body: allDay(
          `${b.paid ? "Pago" : "Pagar"}: ${b.description}${who} - ${brl(b.amount)}`,
          b.due_date!,
          !b.paid,
        ),
      };
    });
}

export function cardClosingEvents(
  month: string,
  cards: { id: string; name: string; closing_day: number }[],
): DesiredEvent[] {
  return cards.map((c) => ({
    key: `card:${c.id}:${month}`,
    month,
    body: allDay(
      `Fecha a fatura: ${c.name}`,
      dateInMonth(month, c.closing_day),
      false,
      "Compras a partir daqui entram na fatura seguinte.",
    ),
  }));
}

/** Revisão semanal (domingo 18h, 15 min) e fechamento mensal (dia 1). `since` fixa o início. */
export function routineEvents(since: string): DesiredEvent[] {
  const d = new Date(`${since}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  const sunday = d.toISOString().slice(0, 10);
  const first = `${addMonthsToMonth(monthOf(since), 1)}-01`;
  return [
    {
      key: "weekly",
      month: null,
      body: {
        summary: "Revisão semanal do dinheiro (15 min)",
        description:
          "Abra o Meu Acessor: gasto contra o limite, contas da semana e avisos.",
        start: { dateTime: `${sunday}T18:00:00`, timeZone: TIME_ZONE },
        end: { dateTime: `${sunday}T18:15:00`, timeZone: TIME_ZONE },
        recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=SU"],
        reminders: {
          useDefault: false,
          overrides: [{ method: "popup", minutes: 10 }],
        },
        transparency: "transparent",
      },
    },
    {
      key: "monthly",
      month: null,
      body: {
        ...allDay("Fechamento do mês no Meu Acessor", first, true),
        recurrence: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=1"],
      },
    },
  ];
}
