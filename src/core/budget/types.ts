/**
 * Contratos do orçamento pessoal. Só tipos — as regras estão em docs/fase1-arquitetura.md.
 *
 * - Finanças implementa os tipos de função (fim do arquivo) em src/core/budget/*, sem banco nem tela.
 * - Integrações implementa `BudgetApi` em src/functions/budget.functions.ts.
 * - Telas só consome `BudgetApi` e os tipos de saída.
 *
 * Valores em reais. Gastos, metas e tetos são sempre POSITIVOS; `amount` de lançamento
 * mantém o sinal de fin_entries (negativo = saída). Datas "AAAA-MM-DD" e meses "AAAA-MM"
 * sempre no fuso America/Sao_Paulo (nunca o relógio do servidor).
 */
import type { LedgerCategory } from "../ledger/categories";
import type { EntryOrigin, Flow, LedgerAccount, EntityId } from "../ledger/types";

export type ISODate = string; // AAAA-MM-DD
export type Month = string; // AAAA-MM
export type BudgetTimeZone = "America/Sao_Paulo";

// ---------------------------------------------------------------------------
// Dados de entrada (o servidor carrega do banco e entrega às funções puras)

export interface BudgetSettings {
  monthly_income: number; // 12000
  spending_limit: number; // 8000
  savings_goal: number; // 4000
  salary_account_id: string | null; // null = qualquer conta bancária Sicoob
  salary_match: string | null;
  salary_min_amount: number;
  sync_enabled: boolean;
  sync_hour: number;
}

export interface BudgetAccount extends LedgerAccount {
  in_personal_budget: boolean;
}

export interface BudgetEntry {
  id: string;
  account_id: string;
  date: ISODate;
  /** raw.creditCardMetadata.purchaseDate, quando houver (parcelas). */
  purchase_date: ISODate | null;
  description: string;
  description_raw: string | null;
  amount: number;
  flow: Flow;
  category: string;
  entity: EntityId;
  origin: EntryOrigin;
  reference_month: Month | null;
  installment_number: number | null;
  total_installments: number | null;
  superseded: boolean;
  /** raw.operationType (identifica a aplicação automática). */
  operation_type: string | null;
}

export interface BudgetRecurring {
  id: string;
  description: string;
  amount: number;
  due_day: number;
  category: string;
  entity: EntityId;
  payment_method: string;
  match_key: string | null;
  starts_on: ISODate;
  ends_on: ISODate | null;
  active: boolean;
}

export interface BudgetRecurringPayment {
  recurring_id: string;
  month: Month;
  /** null = só o valor do mês foi informado. */
  paid: boolean | null;
  amount: number | null;
  entry_id: string | null;
}

export interface Saving {
  id: string;
  date: ISODate;
  amount: number; // positivo = guardou; negativo = retirou
  entry_id: string | null;
  origin: "manual" | "auto";
  status: "confirmed" | "dismissed";
  note: string | null;
}

export interface BudgetData {
  today: ISODate;
  settings: BudgetSettings;
  accounts: BudgetAccount[];
  /** Pelo menos 13 meses para trás e todos os lançamentos futuros. */
  entries: BudgetEntry[];
  categories: LedgerCategory[];
  recurring: BudgetRecurring[];
  recurringPayments: BudgetRecurringPayment[];
  savings: Saving[];
}

// ---------------------------------------------------------------------------
// Saídas

export type AlertLevel = 70 | 90 | 100;

/** Compromisso ainda não lançado/vencido que entra na previsão. */
export interface Commitment {
  kind: "scheduled" | "installment" | "recurring";
  date: ISODate;
  description: string;
  category: string;
  amount: number;
  /** id do lançamento (scheduled/installment) ou do recorrente. */
  ref_id: string;
}

export interface CategoryBudget {
  category_id: string;
  slug: string;
  label: string;
  color: string;
  icon: string | null;
  budget: number | null;
  spent: number;
  committed: number;
  /** spent / budget * 100; null sem teto. */
  usedPct: number | null;
  level: AlertLevel | null;
  highlight: boolean; // restaurantes
}

export interface BudgetSummary {
  month: Month;
  today: ISODate;
  limit: number;
  spent: number; // realizado até hoje
  usedPct: number;
  level: AlertLevel | null;
  committed: number; // soma de `commitments`
  commitments: Commitment[];
  available: number; // limit - spent - committed (pode ser negativo)
  daysLeft: number; // inclui hoje; 0 em mês passado
  perDay: number; // max(0, available) / daysLeft; 0 se daysLeft = 0
  forecast: number; // spent + committed + gasto variável estimado
  forecastOverLimit: number; // max(0, forecast - limit)
}

export interface SalaryPayment {
  entry_id: string;
  date: ISODate;
  amount: number;
  description: string;
}

export interface SavingsProgress {
  month: Month;
  goal: number;
  saved: number; // confirmados no mês (líquido)
  salaryReceived: number;
  salary: SalaryPayment[];
  /** Quanto guardar agora, proporcional ao salário que já entrou, menos o já guardado. */
  toSaveNow: number;
  /** goal - saved, nunca negativo. */
  remaining: number;
}

export interface BudgetOverview {
  summary: BudgetSummary;
  savings: SavingsProgress;
  /** Com teto ou com gasto no mês; restaurantes primeiro, depois por % usado e valor. */
  categories: CategoryBudget[];
  notices: BudgetNotice[];
  sync: SyncStatus;
}

export type NoticeKind = "budget_limit" | "save_goal" | "sync_failed" | "month_close" | "reminder" | "google_failed" | "cash_gap";

export interface NoticeDraft {
  kind: NoticeKind;
  dedupe_key: string;
  title: string;
  body: string;
  data: Record<string, string | number | null>;
}

export interface BudgetNotice extends NoticeDraft {
  id: string;
  created_at: string;
}

export interface NoticeState {
  dedupe_key: string;
  kind: NoticeKind;
  dismissed: boolean;
  resolved: boolean;
}

export interface NoticePlan {
  /** Inserir com ON CONFLICT DO NOTHING. */
  create: NoticeDraft[];
  /** Níveis já ultrapassados: gravar direto como dispensados, para nunca aparecerem. */
  silent: NoticeDraft[];
  /** dedupe_keys a marcar com resolved_at. */
  resolve: string[];
}

export interface SyncStatus {
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  running: boolean;
}

export interface Subscription {
  description: string;
  monthlyAmount: number;
  category: string;
  lastDate: ISODate | null;
}

export interface OverBudget {
  label: string; // "Total do mês" ou nome da categoria
  budget: number;
  spent: number;
  excess: number;
}

export interface CutSuggestion {
  title: string;
  detail: string;
  monthlySaving: number;
}

export interface MonthClose {
  month: Month;
  closed: boolean; // mês já terminou
  limit: number;
  spent: number;
  goal: number;
  saved: number;
  overBudget: OverBudget[];
  subscriptions: Subscription[];
  cuts: CutSuggestion[]; // no máximo 3, maior economia primeiro
}

export type CsvCell = string | number | null | { date: ISODate };

// ---------------------------------------------------------------------------
// Funções puras (Finanças). Nomes dos exports = nome do tipo em camelCase.

/** time.ts */
export type TodayLocal = (now?: Date) => ISODate;
export type LocalHour = (now?: Date) => number;

/** filter.ts — conta como gasto pessoal? Já sem duplicatas arquivo x banco. */
export type IsPersonalExpense = (
  entry: BudgetEntry,
  account: BudgetAccount | undefined,
  category: LedgerCategory,
) => boolean;
export type EffectiveDate = (entry: BudgetEntry) => ISODate;
export type DedupeEntries = (entries: BudgetEntry[]) => BudgetEntry[];

/** forecast.ts */
export type ComputeCommitments = (data: BudgetData, month: Month) => Commitment[];
export type ComputeSummary = (data: BudgetData, month: Month) => BudgetSummary;
export type ComputeCategories = (data: BudgetData, month: Month) => CategoryBudget[];

/** savings.ts */
export type FindSalaryPayments = (data: BudgetData, month: Month) => SalaryPayment[];
export type ComputeSavings = (data: BudgetData, month: Month) => SavingsProgress;
/** Poupança reconhecida sozinha. `link` liga um registro manual ao lançamento do banco. */
export type DetectSavings = (data: BudgetData) => {
  create: Array<{ entry_id: string; date: ISODate; amount: number }>;
  link: Array<{ saving_id: string; entry_id: string }>;
};

/** notices.ts — só para o mês corrente. Não cuida de sync_failed (é do agendador). */
export type PlanNotices = (data: BudgetData, existing: NoticeState[]) => NoticePlan;

/** close.ts / csv.ts */
export type ComputeMonthClose = (data: BudgetData, month: Month) => MonthClose;
export type MonthCsvRows = (data: BudgetData, month: Month) => CsvCell[][];
/** BOM UTF-8, ";", CRLF, decimal com vírgula, data dd/mm/aaaa, texto protegido contra fórmula. */
export type ToCsv = (rows: CsvCell[][]) => string;

// ---------------------------------------------------------------------------
// Server functions (Integrações), todas com requireAuth e validação zod.
// Cada chave é um export de src/functions/budget.functions.ts, chamado como fn({ data }).

export interface BudgetApi {
  /** GET. month omitido = mês corrente. Também detecta poupança e atualiza os avisos. */
  getBudgetOverview: { input: { month?: Month }; output: BudgetOverview };
  getBudgetSettings: { input: void; output: BudgetSettings };
  saveBudgetSettings: { input: Partial<BudgetSettings>; output: BudgetSettings };
  setCategoryBudget: { input: { category_id: string; monthly_budget: number | null }; output: { ok: true } };
  listBudgetAccounts: {
    input: void;
    output: Array<Pick<BudgetAccount, "id" | "name" | "institution" | "kind" | "in_personal_budget">>;
  };
  setAccountInBudget: { input: { id: string; in_personal_budget: boolean }; output: { ok: true } };
  listSavings: { input: { month: Month }; output: Saving[] };
  /** amount negativo = retirada. date omitida = hoje. */
  addSaving: { input: { amount: number; date?: ISODate; entry_id?: string; note?: string }; output: Saving };
  dismissSaving: { input: { id: string }; output: { ok: true } };
  listNotices: { input: void; output: BudgetNotice[] };
  dismissNotice: { input: { id: string }; output: { ok: true } };
  getSyncStatus: { input: void; output: SyncStatus };
  getMonthClose: { input: { month: Month }; output: MonthClose };
  exportMonthCsv: { input: { month: Month }; output: { filename: string; content: string } };
}
