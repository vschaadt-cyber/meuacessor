# Andamento

Conferido em 02/01/2027. Regras do projeto: [AGENTS.md](../AGENTS.md). Cada frente atualiza só a própria seção, no
mesmo pull request da mudança. Repositório público: nada de dados pessoais aqui.

**Objetivo:** um app pessoal que resolva a vida do Vitor: dinheiro, compromissos e recados, usado no iPhone e pelo Claude.

**No ar:** <https://meuacessor.archermc.com.br>, com design (PR 9), secretária (PR 7) e finanças (PR 10), publicados juntos
em 02/01/2027.

**Migrações:** a última na `main` é a `013`. A próxima livre é a `014`.

## Design

Navegação, Início e Movimentações refeitos para o iPhone.

- **Estado:** no ar (PR 9). Testado em iPhone emulado com dados fictícios, não em aparelho real.
- **Navegação no celular:** Início, Movimentações, "+" (notinha, gasto ou entrada, compromisso, conta fixa, guardar), Contas
  e Mais (todas as telas). Menu em `nav.ts`; ações do "+" em `QuickAdd.tsx`.
- **Início:** "Seu dia" (`TodayCard`, da secretária) e "Para resolver", que junta avisos, vencimentos e gastos para arrumar.
  Aviso novo em `fin_notices` aparece ali sozinho; o botão dele entra em `NoticeRow`, no `HomePage.tsx`.
- **Próximo passo:** Cartões, Análises, Metas e Ajustes ainda têm o desenho antigo, só com as cores novas.
- **Depende do Vitor:** usar no iPhone e dizer o que incomoda.

## Finanças pessoais

Dizer se o dinheiro cobre o que vence, arrumar os gastos sem categoria e sugerir tetos.

- **Estado:** no ar (PR 10).
- **Falta de dinheiro:** `CashOutlookCard`, no topo de `/contas`, e o aviso `cash_gap` nos 10 dias antes da falta. Conta
  em `src/core/ledger/outlook.ts`; dados em `src/server/outlook.server.ts`. Só contas pessoais, 27 dias à frente.
- **Arrumar gastos:** `/arrumar` junta por pessoa ou loja o que está sem categoria. Uma escolha vale para o grupo e para
  os próximos iguais. Saque não conta como gasto até ser classificado ali.
- **Tetos:** sugestão em Metas, pela mediana de até 3 meses fechados. Só grava depois do toque em "Usar estes tetos".
- **Migração `013`:** abre a lista de tipos de `fin_notices.kind` e corrige pagamento de fatura contado como gasto.
- **Limite conhecido:** o Sicoob não manda parcelas futuras, então a falta pode aparecer menor que a real até a fatura fechar.
- **Conferido com os dados reais** em 02/01/2027, pelas mesmas funções das telas. O cartão dizia que a entrada de costume
  cobriria a falta mesmo com fatura aberta; a correção do texto está no pull request desta frente, para a próxima publicação.
- **Próximo passo:** juntar e publicar essa correção, com o ok do Vitor. Ideia seguinte: informar à mão o valor da fatura aberta.

## Secretária

Compromissos, pendências e recados, na tela `/secretaria` e no conector do Claude. Detalhes em [secretaria.md](secretaria.md).

- **Estado:** no ar (PR 7, migração `012`), no menu, no "+" e no Início.
- **Como funciona:** o app não fala com o WhatsApp nem envia nada. O Claude lê por outro conector e anota aqui.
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
