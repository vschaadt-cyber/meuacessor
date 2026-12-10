/**
 * Conciliação de "aplicação automática" (varredura / sweep) da conta corrente.
 *
 * Problema real (Sicoob): a conta corrente fica com saldo 0 porque o banco aplica
 * automaticamente o saldo em um RDC/CDB do próprio emissor e resgata a cada débito.
 * A Pluggy devolve esse valor no produto INVESTMENTS, então o saldo disponível
 * "some" da conta.
 *
 * Aqui NÃO se reclassifica investimento por tipo, por emissor ou por liquidez.
 * A única prova aceita é aritmética: o saldo da aplicação é EXATAMENTE igual, em
 * centavos, ao líquido das transações de aplicação/resgate automático da conta.
 * Sem essa igualdade (ou com mais de um candidato) nada é reclassificado.
 *
 * Funções puras — testadas em sweep.test.ts.
 */

export interface SweepTx {
  id: string;
  date: string;
  description: string | null;
  amount: number;
  operationType: string | null;
}

export interface SweepInvestment {
  id: string;
  itemId: string;
  name: string | null;
  type: string | null;
  subtype: string | null;
  balance: number | null;
}

export interface SweepAccount {
  id: string;
  itemId: string;
  type: string | null;
  subtype: string | null;
}

export interface SweepMatch {
  accountId: string;
  investmentId: string;
  amount: number;
  evidence: {
    applied: number;
    redeemed: number;
    net: number;
    txIds: string[];
    investmentBalance: number;
    criterion: "net_sweep_equals_investment_balance";
  };
}

/** Operações de aplicação automática (saída da conta para a aplicação). */
const APPLY_OPS = new Set(["APLICACAO_APLIC_FINANCEIRA", "RENDIMENTO_APLIC_FINANCEIRA"]);
/** Operações de resgate automático (volta da aplicação para a conta). */
const REDEEM_OPS = new Set(["RESGATE_APLIC_FINANCEIRA"]);

const cents = (v: number) => Math.round(v * 100);

/** Transações de varredura automática da conta (aplicação e resgate). */
export function sweepTransactions(txs: SweepTx[]): { applies: SweepTx[]; redeems: SweepTx[] } {
  const applies: SweepTx[] = [];
  const redeems: SweepTx[] = [];
  for (const t of txs) {
    const op = (t.operationType ?? "").toUpperCase();
    if (APPLY_OPS.has(op) && t.amount < 0) applies.push(t);
    else if (REDEEM_OPS.has(op) && t.amount > 0) redeems.push(t);
  }
  return { applies, redeems };
}

/**
 * Retorna a aplicação que comprovadamente é saldo disponível da conta, ou null.
 *
 * Exigências (todas):
 * - conta bancária (BANK) do tipo conta corrente/poupança;
 * - existe ao menos uma aplicação automática nas transações da conta;
 * - líquido aplicado (aplicações - resgates) > 0;
 * - exatamente UMA aplicação do MESMO item com saldo idêntico em centavos ao líquido.
 */
export function reconcileSweepCash(
  account: SweepAccount,
  txs: SweepTx[],
  investments: SweepInvestment[],
): SweepMatch | null {
  const type = (account.type ?? "").toUpperCase();
  const subtype = (account.subtype ?? "").toUpperCase();
  if (type !== "BANK") return null;
  if (subtype !== "CHECKING_ACCOUNT" && subtype !== "SAVINGS_ACCOUNT") return null;

  const { applies, redeems } = sweepTransactions(txs);
  if (applies.length === 0) return null;

  const applied = applies.reduce((s, t) => s + Math.abs(t.amount), 0);
  const redeemed = redeems.reduce((s, t) => s + Math.abs(t.amount), 0);
  const netCents = cents(applied) - cents(redeemed);
  if (netCents <= 0) return null;

  const candidates = investments.filter(
    (i) => i.itemId === account.itemId && i.balance != null && cents(i.balance) === netCents,
  );
  if (candidates.length !== 1) return null;

  const inv = candidates[0]!;
  return {
    accountId: account.id,
    investmentId: inv.id,
    amount: netCents / 100,
    evidence: {
      applied,
      redeemed,
      net: netCents / 100,
      txIds: [...applies, ...redeems].map((t) => t.id),
      investmentBalance: inv.balance ?? 0,
      criterion: "net_sweep_equals_investment_balance",
    },
  };
}

/** Saldo em caixa de uma conta: saldo do banco + aplicação automática comprovada. */
export function accountCashBalance(a: { balance?: number | null; swept_cash?: number | null }): number {
  return (a.balance ?? 0) + (a.swept_cash ?? 0);
}
