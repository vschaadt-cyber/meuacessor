/** Contas do mês contra um PostgreSQL descartável (TEST_DATABASE_URL), como em mcp.test.ts.
 * Com banco, rode com --no-file-parallelism: mcp.test.ts apaga todos os usuários. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  loadMonthBills,
  markRecurringPaid,
  setRecurringMonth,
} from "./bills.server";
import { db } from "./db.server";

const url = process.env.TEST_DATABASE_URL;
const MONTH = "2026-08";

describe.skipIf(!url)("contas fixas do mês (com banco)", () => {
  let sql: ReturnType<typeof db>;
  let userId: string;
  let id: string;
  const bill = async (month = MONTH) =>
    (await loadMonthBills(sql, userId, month))[0];

  beforeEach(async () => {
    process.env.DATABASE_URL = url;
    sql = db();
    await sql`DELETE FROM users WHERE email = 'contas@example.com'`;
    const [u] =
      await sql`INSERT INTO users (email, password_hash) VALUES ('contas@example.com', 'x') RETURNING id`;
    userId = u.id;
    const [r] = await sql`
      INSERT INTO fin_recurring (user_id, description, amount, due_day, starts_on, match_key, amount_varies)
      VALUES (${userId}, 'Aluguel da sala', 900, 20, '2026-01-01', 'sala azul', true) RETURNING id`;
    id = r.id;
  });
  afterAll(async () => {
    if (!sql) return;
    await sql`DELETE FROM users WHERE email = 'contas@example.com'`;
    await sql.end();
  });

  const debit = async () => {
    const [a] =
      await sql`INSERT INTO fin_accounts (user_id, kind, name) VALUES (${userId}, 'bank', 'Conta') RETURNING id`;
    await sql`INSERT INTO fin_entries (user_id, account_id, date, description, amount, origin)
      VALUES (${userId}, ${a.id}, '2026-08-19', 'BOLETO SALA AZUL', -934.2, 'pluggy')`;
  };

  it("usa a média até saber o valor do mês, e só naquele mês", async () => {
    expect(await bill()).toMatchObject({
      amount: 900,
      estimated: true,
      paid: false,
    });
    await setRecurringMonth(sql, userId, {
      recurring_id: id,
      month: MONTH,
      amount: 950.5,
      boleto_code: "1".repeat(47),
    });
    expect(await bill()).toMatchObject({
      amount: 950.5,
      estimated: false,
      paid: false,
      boleto_code: "1".repeat(47),
    });
    expect(await bill("2026-09")).toMatchObject({
      amount: 900,
      estimated: true,
      boleto_code: null,
    });
  });

  it("informar o valor não impede o banco de dar baixa", async () => {
    await setRecurringMonth(sql, userId, {
      recurring_id: id,
      month: MONTH,
      amount: 934.2,
      boleto_code: null,
    });
    await debit();
    expect(await bill()).toMatchObject({ amount: 934.2, paid: true });
  });

  it("sem valor informado, mostra o que o banco debitou", async () => {
    await debit();
    expect(await bill()).toMatchObject({
      amount: 934.2,
      estimated: false,
      paid: true,
    });
  });

  it("marcar como paga sem dizer o valor mantém o valor e o boleto do mês", async () => {
    await setRecurringMonth(sql, userId, {
      recurring_id: id,
      month: MONTH,
      amount: 950.5,
      boleto_code: "1".repeat(47),
    });
    await markRecurringPaid(sql, userId, {
      recurring_id: id,
      month: MONTH,
      paid: true,
    });
    expect(await bill()).toMatchObject({
      amount: 950.5,
      paid: true,
      boleto_code: "1".repeat(47),
    });
  });
});
