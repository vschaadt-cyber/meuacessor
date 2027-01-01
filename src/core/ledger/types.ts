export type EntityId = "pessoal" | "archer" | "luminare";
export type AccountKind = "bank" | "card";
export type Flow = "expense" | "income" | "transfer" | "card_payment" | "investment";
export type EntryOrigin = "pluggy" | "file" | "manual" | "projection";

export interface LedgerAccount {
  id: string;
  kind: AccountKind;
  name: string;
  institution: string | null;
  number: string | null;
  default_entity: EntityId;
  balance: number | null;
  available_balance: number | null;
  /** Aplicação automática comprovadamente igual ao saldo disponível da conta. */
  swept_cash: number | null;
  credit_limit: number | null;
  available_limit: number | null;
  closing_day: number | null;
  due_day: number | null;
  origin: "pluggy" | "manual";
  active: boolean;
  last_synced_at: string | null;
}

export interface LedgerBill {
  id: string;
  account_id: string;
  reference_month: string;
  closing_date: string | null;
  due_date: string | null;
  total: number;
  paid: boolean;
  paid_at: string | null;
  origin: string;
  superseded: boolean;
}

export type { EntryRawDisplay } from "./display";
import type { EntryRawDisplay } from "./display";

export interface LedgerEntry {
  id: string;
  account_id: string;
  bill_id: string | null;
  date: string;
  description: string;
  description_raw: string | null;
  amount: number; // negativo = saída, positivo = entrada
  flow: Flow;
  category: string;
  entity: EntityId;
  status: "review" | "classified";
  origin: EntryOrigin;
  reference_month: string | null;
  installment_number: number | null;
  total_installments: number | null;
  /** Mês em que a fatura desta compra fecha (AAAA-MM), informado pelo banco. */
  bill_forecast?: string | null;
  superseded: boolean;
  /** Apenas campos de exibição extraídos do payload bruto (sem documentos/ids). */
  raw: EntryRawDisplay | null;
}

export interface LedgerRule {
  id: string;
  match_key: string;
  account_id: string | null;
  priority: number;
  entity: EntityId | null;
  category: string | null;
  clean_name: string | null;
  sample: string | null;
  active: boolean;
}

export interface LedgerSnapshot {
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  bills: LedgerBill[];
  rules: LedgerRule[];
  lastSync: string | null;
}

export const FLOW_LABEL: Record<Flow, string> = {
  expense: "Saída",
  income: "Entrada",
  transfer: "Transferência",
  card_payment: "Pagamento de fatura",
  investment: "Aplicação",
};
