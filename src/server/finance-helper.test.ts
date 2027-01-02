/** Aviso de falta de dinheiro e classificação em grupo, contra um PostgreSQL descartável. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { todayLocal } from "@/core/budget/time";
import { addDays } from "@/core/ledger/home";
import { db } from "./db.server";
import { loadCashOutlook, storeCashNotice } from "./outlook.server";
import {
  classifyGroup,
  keepAsTransfer,
  loadReviewGroups,
} from "./review.server";

const url = process.env.TEST_DATABASE_URL;
const EMAIL = "financas@example.com";

describe.skipIf(!url)("finanças (com banco)", () => {
  let sql: ReturnType<typeof db>;
  let userId: string;
  let bank: string;
  const today = todayLocal();
  const add = async (
    description: string,
    amount: number,
    flow = "expense",
    user = userId,
    account = bank,
  ) => {
    const [r] = await sql`
      INSERT INTO fin_entries (user_id, account_id, date, description, description_raw, amount, flow, origin)
      VALUES (${user}, ${account}, ${today}, ${description}, ${description}, ${amount}, ${flow}, 'pluggy') RETURNING id`;
    return r.id as string;
  };
  const notices = () =>
    sql`SELECT title, resolved_at IS NOT NULL AS resolved FROM fin_notices WHERE user_id = ${userId} AND kind = 'cash_gap'`;

  beforeEach(async () => {
    process.env.DATABASE_URL = url;
    sql = db();
    await sql`DELETE FROM users WHERE email LIKE ${"%" + EMAIL}`;
    const [u] =
      await sql`INSERT INTO users (email, password_hash) VALUES (${EMAIL}, 'x') RETURNING id`;
    userId = u.id;
    const [a] = await sql`
      INSERT INTO fin_accounts (user_id, kind, name, balance) VALUES (${userId}, 'bank', 'Conta', 100) RETURNING id`;
    bank = a.id;
    await sql`INSERT INTO fin_categories (user_id, slug, label) VALUES (${userId}, 'casa', 'Casa')`;
  });
  afterAll(async () => {
    if (!sql) return;
    await sql`DELETE FROM users WHERE email LIKE ${"%" + EMAIL}`;
    await sql.end();
  });

  it("avisa a falta, resolve quando o dinheiro entra, reabre se voltar e respeita o dispensar", async () => {
    const due = addDays(today, 3);
    await sql`
      INSERT INTO fin_recurring (user_id, description, amount, due_day, starts_on)
      VALUES (${userId}, 'Aluguel', 900, ${Number(due.slice(8, 10))}, ${addDays(today, -60)})`;
    await storeCashNotice(sql, userId);
    await storeCashNotice(sql, userId);
    const [n, ...rest] = await notices();
    expect(rest).toEqual([]);
    expect(n.title.replace(/\s/g, " ")).toBe(
      `Faltam R$ 800,00 até ${due.slice(8, 10)}/${due.slice(5, 7)}`,
    );

    await sql`UPDATE fin_accounts SET balance = 5000 WHERE id = ${bank}`;
    await storeCashNotice(sql, userId);
    expect(await notices()).toMatchObject([{ resolved: true }]);

    await sql`UPDATE fin_accounts SET balance = 0 WHERE id = ${bank}`;
    await storeCashNotice(sql, userId);
    expect(await notices()).toMatchObject([{ resolved: false }]);

    await sql`UPDATE fin_notices SET dismissed_at = now(), title = 'visto' WHERE user_id = ${userId}`;
    await storeCashNotice(sql, userId);
    expect(await notices()).toMatchObject([{ title: "visto" }]);
  });

  it("fatura já debitada não vence de novo; conta fixa no cartão fica fora; atrasada continua", async () => {
    const [card] = await sql`
      INSERT INTO fin_accounts (user_id, kind, name, balance) VALUES (${userId}, 'card', 'Cartão', 500) RETURNING id`;
    await sql`
      INSERT INTO fin_bills (user_id, account_id, reference_month, closing_date, due_date, total)
      VALUES (${userId}, ${card.id}, '2000-01', ${addDays(today, -4)}, ${addDays(today, 4)}, 500)`;
    const fixed = (name: string, method: string, date: string) => sql`
      INSERT INTO fin_recurring (user_id, description, amount, due_day, payment_method, starts_on)
      VALUES (${userId}, ${name}, 60, ${Number(date.slice(8, 10))}, ${method}, ${date})`;
    await fixed("Streaming", "cartao", addDays(today, 2));
    await fixed("Atrasada", "boleto", addDays(today, -2));
    const names = async () =>
      (await loadCashOutlook(sql, userId)).items.map(
        (i) => i.description.split(" (")[0],
      );
    expect(await names()).toEqual(["Atrasada", "Fatura Cartão"]);
    await add("PAGAMENTO FATURA", -500, "card_payment");
    expect(await names()).toEqual(["Atrasada"]);
  });

  it("classifica o grupo, guarda a regra uma vez e não toca em outro usuário", async () => {
    const [other] =
      await sql`INSERT INTO users (email, password_hash) VALUES (${"outro-" + EMAIL}, 'x') RETURNING id`;
    const [oa] =
      await sql`INSERT INTO fin_accounts (user_id, kind, name) VALUES (${other.id}, 'bank', 'X') RETURNING id`;
    const text = "PIX EMITIDO OUTRA IF - Pagamento Pix|@***.111.222-**|@ - Pag";
    const foreign = await add(text, -5, "expense", other.id, oa.id);
    await add(text, -10);
    await add(text, -20);
    const [g] = await loadReviewGroups(sql, userId);
    expect(g).toMatchObject({ key: "pix 111222", count: 2, named: false });
    const choice = {
      ids: [...g.ids, foreign],
      key: g.key,
      category: "casa",
      entity: "pessoal",
      name: "Jardineiro",
      asExpense: false,
    };
    expect(await classifyGroup(sql, userId, choice)).toBe(2);
    await classifyGroup(sql, userId, choice);
    expect(await loadReviewGroups(sql, userId)).toEqual([]);
    expect(
      await sql`SELECT match_key, category, clean_name FROM fin_rules WHERE user_id = ${userId}`,
    ).toMatchObject([
      { match_key: "pix 111222", category: "casa", clean_name: "Jardineiro" },
    ]);
    const [f] =
      await sql`SELECT category, status FROM fin_entries WHERE id = ${foreign}`;
    expect(f).toMatchObject({ category: "outros", status: "review" });
    await expect(
      classifyGroup(sql, userId, { ...choice, category: "nao-existe" }),
    ).rejects.toThrow();
  });

  it("saque vira gasto só quando o dono diz", async () => {
    const spent = await add("SAQUE NA AGENCIA", -300, "transfer");
    const kept = await add("SAQUE NA AGENCIA", -200, "transfer");
    await classifyGroup(sql, userId, {
      ids: [spent],
      key: "",
      category: "casa",
      entity: "pessoal",
      name: null,
      asExpense: true,
    });
    await keepAsTransfer(sql, userId, [kept]);
    expect(await loadReviewGroups(sql, userId)).toEqual([]);
    const rows =
      await sql`SELECT id, flow FROM fin_entries WHERE user_id = ${userId}`;
    expect(Object.fromEntries(rows.map((r) => [r.id, r.flow]))).toEqual({
      [spent]: "expense",
      [kept]: "transfer",
    });
  });
});
