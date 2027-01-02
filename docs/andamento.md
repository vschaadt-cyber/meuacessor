# Andamento

Conferido em 02/01/2027. Regras do projeto: [AGENTS.md](../AGENTS.md). Cada frente atualiza só a própria seção, no
mesmo pull request da mudança. Repositório público: nada de dados pessoais aqui.

**Objetivo:** um app pessoal que resolva a vida do Vitor: dinheiro, compromissos e recados, usado no iPhone e pelo Claude.

**No ar:** <https://meuacessor.archermc.com.br>, commit `6238a7c` (PR 6), publicado em 02/01/2027.

**Migrações:** a última na `main` é a `011`. Reservadas: `012` secretária, `013` finanças. A próxima livre é a `014`.

## Design

Navegação, Início e Movimentações refeitos para o iPhone.

- **Estado:** pronto no [PR 9](https://github.com/vschaadt-cyber/meuacessor/pull/9), branch `claude/project-thread-2pu4zr`.
  Testado em iPhone emulado com dados fictícios, não em aparelho real.
- **Depende do Vitor:** ok para juntar na `main` e publicar.
- **Navegação no celular:** Início, Movimentações, "+" (notinha, gasto ou entrada, conta fixa, guardar), Contas e Mais
  (todas as telas). Menu em `nav.ts`; ações do "+" em `QuickAdd.tsx`.
- **Início:** a lista "Para resolver" junta avisos, vencimentos e lançamentos a conferir. Aviso novo em `fin_notices`
  aparece ali sozinho; o botão dele entra em `NoticeRow`, no `HomePage.tsx`.
- **Arquivos reservados até o PR 9 entrar:** `nav.ts`, `AppShell.tsx`, `HomePage.tsx`, `BudgetPanel.tsx`, `StatementPage.tsx`,
  `RecurringPage.tsx`, `MonthBillsPage.tsx`, `styles.css` e `__root.tsx`.
- **Próximo passo, quando as outras frentes entrarem na `main`:** da secretária, `/secretaria` no menu, `/secretaria?novo=1`
  no "+" e `TodayCard` no Início, logo depois de "Para resolver". De finanças, `/arrumar` no menu e no link "para conferir",
  `CashOutlookCard` e o botão do aviso `cash_gap`, que leva a `/contas`.
- **Ainda no visual antigo:** Cartões, Análises, Metas e Ajustes só receberam as cores novas.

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

Compromissos, pendências e recados, na tela `/secretaria` e no conector do Claude. Detalhes em [secretaria.md](secretaria.md).

- **Estado:** código pronto, revisado e testado no [PR 7](https://github.com/vschaadt-cyber/meuacessor/pull/7), branch
  `claude/project-thread-0dk6oh`. Migração `012`. Ainda não está no ar.
- **Como funciona:** o app não fala com o WhatsApp nem envia nada. O Claude lê por outro conector e anota aqui.
- **Próximo passo:** o Vitor decidiu (02/01/2027) publicar a secretária só junto com o design novo. A frente de design
  encaixa a tela no menu e o `TodayCard` no Início; não publicar o PR 7 sozinho.
- **Depende do Vitor:** salvar no Claude a habilidade `secretaria-pessoal` (já proposta) e ligar o
  conector do app em claude.ai ([passo a passo](fase2-conector.md)).
- **Não testado:** Safari do iPhone. **Ideia seguinte:** resumo automático de manhã e à noite.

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
