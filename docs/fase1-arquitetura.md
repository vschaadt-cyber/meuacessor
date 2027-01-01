# Fase 1: orçamento pessoal

Contratos: `src/core/budget/types.ts`. Migração: `db/migrations/007_budget.sql`.

## Modelo de dados

| Onde | Para quê |
|---|---|
| `fin_budget_settings` | renda, limite de gasto, meta de poupança, como achar o salário, hora da sincronização |
| `fin_accounts.in_personal_budget` | conta dentro/fora do orçamento (cartão Porto entra como fora) |
| `fin_categories.monthly_budget` | teto por categoria (já existia) |
| `fin_savings` | o que foi guardado (manual ou reconhecido no extrato) |
| `fin_notices` | avisos, sem repetição (`dedupe_key`) |
| `fin_job_runs` | trava diária do agendador |
| `fin_entries`, `fin_recurring`, `fin_recurring_payments`, `pluggy_sync_runs` | reaproveitados |

`fin_bills` não soma no orçamento: a fatura é o total de compras já contadas.

## Regras

**Data.** "Hoje", mês e hora sempre em America/Sao_Paulo via `Intl` (o contêiner roda em UTC).

**É gasto pessoal** quando: `entity = 'pessoal'`, conta com `in_personal_budget`, `flow = 'expense'`,
`amount < 0`, categoria com `counts_as_spending`, não `superseded` e `operation_type` fora de
`APLICACAO_APLIC_FINANCEIRA` / `RENDIMENTO_APLIC_FINANCEIRA`. Transferência, pagamento de fatura e
aplicação ficam fora pelo `flow`.

**Duplicatas.** Mesmo cartão com lançamento `file` (PDF) e `pluggy`: mesmo valor e data com até
2 dias de diferença conta uma vez (fica o do banco). Cada lançamento casa no máximo uma vez.

**Data da parcela.** Se `installment_number > 1` e `date = purchase_date`, a data efetiva é
`purchase_date + (n - 1)` meses.

**Compromissos** (sem contar duas vezes, nesta ordem):
1. `scheduled`: lançamentos do mês com data futura.
2. `installment`: parcelas que faltam, a partir da maior conhecida de cada série
   (conta + `merchantKey` + total de parcelas + valor com folga de R$ 1); só se o número ainda não existe.
3. `recurring`: recorrente ativo, pessoal, dentro de `starts_on`/`ends_on`, sem pagamento marcado e
   sem lançamento casado (`entry_id`, ou `match_key` na descrição como em `getMonthBills`; sem
   `match_key`, mesmo `merchantKey` e valor ±15%). O casamento também olha os itens 1 e 2; cada
   lançamento casa com um só recorrente. Marcado como pago, sem lançamento e em dinheiro: soma no realizado;
   em boleto/pix (ou outro meio) continua compromisso até o lançamento chegar. Marcado como pago e
   ligado a lançamento `transfer`: soma no realizado, uma vez.
   Sem nada marcado, recorrente com `match_key` que casa com saída `transfer` (ou boleto lido como
   `card_payment`, nunca fatura de cartão) também soma no realizado, salvo `paid = false` à mão.

**Previsão** = realizado + compromissos + variável por dia × dias restantes (depois de hoje).
Variável = gasto que não é parcela nem recorrente. Taxa = `p × taxa do mês + (1 - p) × média diária
dos 3 meses anteriores`, com `p` = fração do mês decorrida (sem histórico, só o mês). A taxa do mês
divide por no mínimo 7 dias e deixa de fora compra avulsa acima de 10% do limite (ela conta no
realizado, mas não é extrapolada); a média histórica usa tudo. Mês passado: previsão = realizado.

**Pode gastar por dia** = `max(0, limite - realizado - compromissos) / dias restantes (com hoje)`.

**Poupança.** A varredura do Sicoob nunca conta. Reconhece sozinho só: descrição com `POUPAN` (aplicar soma,
resgatar subtrai), com `flow` `investment` ou `transfer`, e `operation_type` que não seja `*_APLIC_FINANCEIRA`.
O resto o dono registra em "Já guardei". Registro manual e lançamento do banco com mesmo valor e até 5 dias
de diferença são ligados, não somados. Lançamento já em `fin_savings` (mesmo dispensado) não volta.

**Salário.** Entrada em conta pessoal: `salary_account_id` (ou conta Sicoob), `amount >= salary_min_amount`,
categoria diferente de `ajustes`, contendo `salary_match` se preenchido. Aceita `flow = 'income'`;
aceita também `transfer` só quando `salary_match` casa (TED vira transferência na normalização).

**Quanto guardar agora.** Alvo = meta se o salário recebido ≥ 90% da renda; senão meta × recebido / renda.
`toSaveNow = max(0, alvo - guardado)`.

**Avisos** (só mês corrente, sobre o realizado):
- Limite: `limit:total:AAAA-MM:70|90|100` e `limit:cat:<category_id>:AAAA-MM:70|90|100`.
  Só o nível mais alto vai em `create`; os menores vão em `silent`. Se um nível maior surge, resolve o anterior.
  Aviso aberto cujo nível deixou de valer é resolvido; cada nível avisa no máximo uma vez por mês.
- Guardar: `save:AAAA-MM:<entry_id do último salário>`, se `toSaveNow >= 1`. Valor acumulado, então
  com 2 pagamentos não pede em dobro. O aviso novo ou a meta atingida resolvem os anteriores.
- Valor mudou num aviso aberto (mesma chave): o servidor atualiza `title`, `body` e `data`.
- Fechamento: `close:AAAA-MM` do mês anterior, nos dias 1 a 7.
- Sincronização: chave `sync:AAAA-MM-DD`; no máximo um aberto (índice); resolve no primeiro sucesso.

**Agendador** (dentro do app). Tique a cada 15 min; se a hora local ≥ `sync_hour`, `sync_enabled` e há
`PIERRE_API_KEY`, reserva o dia em `fin_job_runs` com um único `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`
(retoma só se `ok` não for true, `attempts < 3` e `started_at` há mais de 1 h). Roda `runBankSync` com
`refresh: true`, depois poupança e avisos. Avisa falha só na 3ª tentativa. Iniciado uma vez por processo
(flag em `globalThis`), fora de teste e build; o healthcheck em `/login` garante a carga após reiniciar.

**Fechamento.** Calculado na hora, sem foto gravada (usa metas atuais).
- Acima do teto: total e categorias.
- Assinaturas: categoria `assinaturas`, recorrentes dessa categoria e cobranças de mesmo `merchantKey`
  e valor (±5%) nos 3 últimos meses (excluir parcelas), sem repetir.
- 3 cortes com valor em R$, da maior economia para a menor: excesso de restaurantes (ou 30% do gasto),
  assinaturas, categorias de `estilo_vida` acima do teto ou da média de 3 meses.

**CSV.** Texto que começa com `=`, `+`, `-`, `@`, tab ou CR ganha `'` na frente; aspas dobradas;
números saem como número (sem o prefixo).

## Divisão de arquivos

**Finanças** (`src/core/budget/*` + testes):
`time.ts`, `filter.ts`, `forecast.ts`, `savings.ts`, `notices.ts`, `close.ts`, `csv.ts`.
Única exceção fora da pasta: `todayISO()` em `src/core/ledger/spending.ts` passa a usar `todayLocal`.

**Integrações** (`src/server/*`, `src/functions/*` e a chamada do agendador em `src/server.ts`):
`server/budget-data.server.ts`, `server/budget-notices.server.ts`, `server/scheduler.server.ts`,
`functions/budget.functions.ts`. `paid_at` em `recurring.functions.ts` passa a usar `todayLocal`.
Não incluir `in_personal_budget` no UPDATE da ingestão.

**Telas** (`src/components/*`, `src/routes/*`): consomem só `BudgetApi`.
- Início: gasto x limite, por dia, previsão, guardado x meta e avisos abertos (só o que pede ação).
- Uma tela "Metas": valores, tetos, contas fora do orçamento, "Já guardei".
- Fechamento em Análises, com botão de exportar (Blob com `content`).

## Limites conhecidos

- Duplicata arquivo x banco só é comparada dentro da mesma conta: fatura em PDF importada num cartão
  separado do cartão conectado conta em dobro.
- `match_key` genérico (ex.: "posto") pode casar com uma compra pequena e tirar o recorrente inteiro
  da previsão.
- Estorno no cartão chega como `card_payment` e não abate o gasto.
- Pix/TED para conta própria sem marcação pode contar errado; o dono corrige o tipo no lançamento.
- Fases futuras (MCP, Agenda/Drive, Sicoob, Pix com passkey): as regras ficam puras em `core/`, e os
  servidores em `server/`, reutilizáveis fora das server functions. Nada delas é criado agora.
