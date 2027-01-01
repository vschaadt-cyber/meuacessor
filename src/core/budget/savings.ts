/** Salário recebido, dinheiro guardado e poupança reconhecida no extrato. */
import { cents, normalizeText, round2, sum } from "./money";
import { dayDiff, monthOf } from "./time";
import type {
  BudgetAccount,
  BudgetData,
  BudgetEntry,
  ComputeSavings,
  DetectSavings,
  FindSalaryPayments,
} from "./types";

const isSicoob = (a: BudgetAccount) =>
  /SICOOB|GIGATE/.test(normalizeText(`${a.institution ?? ""} ${a.name}`));

const textOf = (e: BudgetEntry) =>
  normalizeText(`${e.description} ${e.description_raw ?? ""}`);

export const findSalaryPayments: FindSalaryPayments = (data, month) => {
  const { salary_account_id, salary_match, salary_min_amount } = data.settings;
  const match = normalizeText(salary_match);
  const accounts = new Set(
    data.accounts
      .filter((a) =>
        salary_account_id
          ? a.id === salary_account_id
          : a.kind === "bank" && a.default_entity === "pessoal" && isSicoob(a),
      )
      .map((a) => a.id),
  );
  return data.entries
    .filter((e) => {
      if (e.superseded || !accounts.has(e.account_id) || e.entity !== "pessoal")
        return false;
      if (monthOf(e.date) !== month || e.date > data.today) return false;
      if (
        e.amount <= 0 ||
        e.amount < salary_min_amount ||
        e.category === "ajustes"
      )
        return false;
      if (match && !textOf(e).includes(match)) return false;
      return e.flow === "income" || (e.flow === "transfer" && !!match);
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map((e) => ({
      entry_id: e.id,
      date: e.date,
      amount: e.amount,
      description: e.description,
    }));
};

export const computeSavings: ComputeSavings = (data, month) => {
  const { savings_goal: goal, monthly_income: income } = data.settings;
  const salary = findSalaryPayments(data, month);
  const salaryReceived = sum(salary, (s) => s.amount);
  const saved = sum(
    data.savings.filter(
      (s) => s.status === "confirmed" && monthOf(s.date) === month,
    ),
    (s) => s.amount,
  );
  let target = 0;
  if (salaryReceived > 0) {
    // cobre também renda zero (sem divisão)
    target =
      salaryReceived >= income * 0.9 ? goal : (goal * salaryReceived) / income;
  }
  return {
    month,
    goal,
    saved,
    salaryReceived,
    salary,
    toSaveNow: Math.max(0, round2(target - saved)),
    remaining: Math.max(0, round2(goal - saved)),
  };
};

export const detectSavings: DetectSavings = (data) => {
  const accounts = new Map(data.accounts.map((a) => [a.id, a]));
  const found = data.entries
    .filter((e) => {
      const account = accounts.get(e.account_id);
      return (
        !e.superseded &&
        e.amount !== 0 &&
        e.date <= data.today &&
        e.entity === "pessoal" &&
        account?.kind === "bank" &&
        account.in_personal_budget &&
        (e.flow === "investment" || e.flow === "transfer") &&
        !(e.operation_type ?? "").toUpperCase().endsWith("_APLIC_FINANCEIRA") &&
        textOf(e).includes("POUPAN") &&
        // crédito do banco, não é o dono guardando nem retirando
        !/RENDIMENTO|\bREND\b|JUROS|REMUNERA/.test(textOf(e))
      );
    })
    // saídas primeiro: numa transferência com os dois lados no extrato, vale o lado que saiu
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.amount - b.amount ||
        a.id.localeCompare(b.id),
    );

  const known = new Set(data.savings.map((s) => s.entry_id).filter(Boolean));
  const mirrored = new Set<string>();
  const create: Array<{ entry_id: string; date: string; amount: number }> = [];
  const link: Array<{ saving_id: string; entry_id: string }> = [];
  const linked = new Set<string>();

  for (const e of found) {
    if (mirrored.has(e.id)) continue;
    const mirror = found.find(
      (o) =>
        o !== e &&
        !mirrored.has(o.id) &&
        o.account_id !== e.account_id &&
        cents(o.amount) === -cents(e.amount) &&
        Math.abs(dayDiff(e.date, o.date)) <= 1,
    );
    if (mirror) {
      mirrored.add(e.id).add(mirror.id);
      if (known.has(mirror.id)) continue;
    }
    if (known.has(e.id)) continue;

    const text = textOf(e);
    const amount = /RESGAT/.test(text)
      ? -Math.abs(e.amount)
      : /APLIC|DEPOSIT/.test(text)
        ? Math.abs(e.amount)
        : -e.amount;

    const manual = data.savings
      .filter(
        (s) =>
          s.origin === "manual" &&
          s.status === "confirmed" &&
          !s.entry_id &&
          !linked.has(s.id) &&
          cents(s.amount) === cents(amount) &&
          Math.abs(dayDiff(s.date, e.date)) <= 5,
      )
      .sort(
        (a, b) =>
          Math.abs(dayDiff(a.date, e.date)) - Math.abs(dayDiff(b.date, e.date)),
      )[0];
    if (manual) {
      linked.add(manual.id);
      link.push({ saving_id: manual.id, entry_id: e.id });
    } else {
      create.push({ entry_id: e.id, date: e.date, amount });
    }
  }
  return { create, link };
};
