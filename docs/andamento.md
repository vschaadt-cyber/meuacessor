# Andamento

Conferido em 02/01/2027. Regras do projeto: [AGENTS.md](../AGENTS.md). Cada frente atualiza só a própria seção, no
mesmo pull request da mudança. Repositório público: nada de dados pessoais aqui.

**Objetivo:** um app pessoal que resolva a vida do Vitor: dinheiro, compromissos e recados, usado no iPhone e pelo Claude.

**No ar:** <https://meuacessor.archermc.com.br>, commit `6238a7c` (PR 6), publicado em 02/01/2027.

**Migrações:** a última na `main` é a `011`. Reservadas: `012` secretária, `013` finanças. A próxima livre é a `014`.

## Design

Navegação, Início e Movimentações refeitos para o iPhone.

- **Estado:** em curso, sem branch no GitHub ainda.
- **Navegação nova no celular:** Início, Movimentações, botão "+" (notinha, gasto, conta fixa, guardar, lembrete),
  Contas e Mais (todas as telas). No Início, uma lista "Para resolver", com avisos e vencimentos.
- **Arquivos reservados:** `nav.ts`, `AppShell.tsx`, `HomePage.tsx`, `BudgetPanel.tsx`, `StatementPage.tsx`,
  `styles.css`, `__root.tsx` e a rota nova `/mais`. As outras frentes entregam rota ou componente próprio, e esta encaixa.
- **Para encaixar:** da secretária, `/secretaria`, `/secretaria?novo=1` no "+" e `TodayCard` no Início. De finanças,
  `/arrumar`, `CashOutlookCard` e o botão do aviso `cash_gap`, que leva a `/contas`.

## Finanças pessoais

Dizer se o dinheiro cobre o que vence, arrumar os gastos sem categoria e sugerir tetos.

- **Estado:** pull request aberto, branch `claude/project-thread-duigpg`. Ainda fora do ar.
- **Falta de dinheiro:** `CashOutlookCard`, no topo de `/contas`, e o aviso `cash_gap` nos 10 dias antes da falta. Conta
  em `src/core/ledger/outlook.ts`; dados em `src/server/outlook.server.ts`. Só contas pessoais, 27 dias à frente.
- **Arrumar gastos:** `/arrumar` junta por pessoa ou loja o que está sem categoria. Uma escolha vale para o grupo e para
  os próximos iguais. Saque não conta como gasto até ser classificado ali.
- **Tetos:** sugestão em Metas, pela mediana de até 3 meses fechados. Só grava depois do toque em "Usar estes tetos".
- **Migração `013`:** abre a lista de tipos de `fin_notices.kind` e corrige pagamento de fatura contado como gasto.
- **Limite conhecido:** o Sicoob não manda parcelas futuras, então a falta pode aparecer menor que a real até a fatura fechar.
- **Próximo passo:** com o ok do Vitor, juntar e publicar; conferir `/contas` com os dados reais. A frente de design
  encaixa `/arrumar` no menu: até lá, só se chega pelo link em Metas.

## Secretária

Compromissos, pendências e recados, na tela `/secretaria` e no conector do Claude.

- **Estado:** [PR 7](https://github.com/vschaadt-cyber/meuacessor/pull/7) aberto, branch `claude/project-thread-0dk6oh`.
  Detalhes em `docs/secretaria.md`, nessa branch.
- **Como funciona:** o app não fala com o WhatsApp nem envia nada. O Claude lê por outro conector e anota aqui.
- **Falta:** juntar o PR 7, encaixar no menu (frente de design) e ensinar o Claude a ler o WhatsApp e anotar no app.

## Notinhas

- **Estado:** no ar (PRs 3 a 6). Foto, QR code, colar o texto da Receita ou pelo Claude. Detalhes em [notinhas.md](notinhas.md).
- **IA da foto:** Gemini, por decisão do Vitor. Para trocar para o Claude, basta pôr uma chave da Anthropic em
  `RECEIPTS_AI_KEY` no `.env` da VPS e recriar o app. Não use `ANTHROPIC_API_KEY` para isso: ela liga também a
  classificação dos lançamentos por IA, que ele não pediu.
- **Falta:** testar com uma foto de verdade no iPhone.

## Feito antes

- App refeito fora do Lovable, com PostgreSQL próprio na VPS e login próprio.
- Bancos pela Pierre, orçamento, metas, fechamento do mês e conector do Claude.
- Fatura do mês separada do total devido no cartão (PR 1).
- Contas fixas com chave Pix, valor variável e código do boleto (PR 2).

## Pendente, sem ninguém trabalhando

- **Google Agenda e Drive:** o código está pronto, mas não foi testado com o Google real. O Vitor precisa criar as
  credenciais ([passo a passo](fase3-google.md)).
- **Sicoob direto:** depende de acesso com a cooperativa e de certificado ([o que pedir](fase4-sicoob.md)).
- **Chat com IA dentro do app:** desligado por decisão do Vitor. Quando voltar, será com o Claude.
