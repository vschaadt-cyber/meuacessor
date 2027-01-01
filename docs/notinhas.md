# Notinhas

Tela **Movimentações > Notinhas** (`/notas`). A nota guarda loja, itens e total e se liga ao
lançamento do banco; sozinha ela nunca conta como gasto, para não somar duas vezes.

- **Fotografar notinha:** lê o QR code no aparelho e manda a foto para o Claude preencher loja,
  total, pagamento e itens. Só aparece com `RECEIPTS_AI_KEY` (só para isso) ou `ANTHROPIC_API_KEY`
  (liga também a classificação dos lançamentos por IA) configurada. Uso pago por nota.
- **Escanear QR code:** funciona sem chave. O QR code traz só a chave de acesso; loja, total e
  pagamento são digitados. A loja é lembrada nas próximas notas do mesmo CNPJ.
- **Pelo Claude:** mande a foto na conversa, com o conector ligado ([fase2-conector.md](fase2-conector.md)).

## Por que o app não baixa a nota da Receita

O site da SEF de Santa Catarina pede verificação humana (Cloudflare Turnstile) ao abrir o endereço
do QR code. O servidor não tem como consultar sozinho e não tentamos contornar. Ao escanear, o app
mostra o link para você abrir a nota no navegador.

## No iPhone

1. Abra o app no Safari e toque em **Compartilhar > Adicionar à Tela de Início**.
2. Abra pelo ícone e entre uma vez. O login do ícone é separado do login do Safari.

O login vale 365 dias e se renova a cada dia de uso. Trocar a senha encerra as outras sessões.
