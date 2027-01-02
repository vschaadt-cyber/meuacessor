# Meu Acessor

Controle financeiro pessoal e das empresas (Pessoal, Archer e Luminare): contas, cartões,
faturas, gastos por categoria, receitas, contas do mês e recorrentes. Os dados bancários
chegam pela [Pierre Finance](https://docs.pierre.finance) (Open Finance) ou por importação de fatura em PDF.

Regras para agentes de código (Antigravity, Claude Code): [AGENTS.md](AGENTS.md). O que está feito, em curso e
pendente: [docs/andamento.md](docs/andamento.md).

## Orçamento pessoal

- **Início:** gasto pessoal do mês contra o limite (R$ 8.000), quanto dá para gastar por dia, previsão de fechamento,
  quanto já foi guardado da meta (R$ 4.000) e os avisos que pedem ação.
- **Metas** (em Contas e metas): limite, meta, salário, teto por categoria, contas fora do orçamento e o que foi guardado.
- **Fechamento** (em Mais, Análises): o que passou do teto, assinaturas, 3 cortes sugeridos e planilha (CSV para Excel).
- Só entra o gasto **pessoal**. Transferência, pagamento de fatura, poupança e cartão marcado fora do orçamento não contam.
- Se o salário chega por TED, preencha em Metas quem paga (como aparece no extrato), senão não há aviso de guardar.
- Conta paga por TED ou boleto que é fixa (aluguel, por exemplo): cadastre em Contas fixas com o texto de reconhecimento.
- Os bancos são atualizados sozinhos uma vez por dia; três falhas seguidas no dia geram um aviso.

Regras em detalhe: `docs/fase1-arquitetura.md`.

## Navegação

No celular: Início, Movimentações, "+" (registrar), Contas e Mais, que lista todas as telas. No computador, a lateral.
Tela nova: inclua em `src/components/dashboard/nav.ts` e ela aparece nos dois. Ação de registrar: `QuickAdd.tsx`.

## Claude (conector)

O app é também um servidor MCP (`/mcp`) com OAuth, para perguntar ao Claude sobre o dinheiro e
fazer anotações simples. Nunca paga nada. Como conectar: `docs/fase2-conector.md`.

## Secretária

Compromissos, pendências e recados em `/secretaria`. O Claude anota a partir do que você pede ou do que
lê no WhatsApp pessoal; o app não envia mensagens. Detalhes: `docs/secretaria.md`.

## Google Agenda e Drive (opcional)

Vencimentos, fechamento das faturas e revisões no calendário "Meu Acessor"; comprovantes, boletos e a
planilha do fechamento na pasta "Meu Acessor" do Drive. Conecta-se em Minha conta, separado do login.
O que configurar: `docs/fase3-google.md`.

## Tecnologia

- **App:** React 19 + TanStack Start (servidor Node), Tailwind e shadcn/ui
- **Banco:** PostgreSQL puro, com migrações em SQL (`db/migrations`) e consultas escritas à mão (biblioteca `postgres`)
- **Login:** email e senha próprios (scrypt), sessão em cookie httpOnly
- **IA (opcional):** Claude, da Anthropic, para classificar lançamentos e ler PDFs. Sem chave, o app funciona só com regras e histórico.
- **Publicação:** Docker Compose na VPS (Postgres + app + backup diário), com HTTPS pelo Traefik que já roda lá

## Organização

```
src/
  core/        regras de negócio puras (sem banco, sem tela) + testes
  server/      só roda no servidor: banco, login, Pierre (bancos), IA, ingestão
  functions/   server functions chamadas pelas telas (sempre exigem login)
  hooks/       hooks de dados das telas
  components/  telas e componentes
  routes/      rotas (arquivos = páginas)
db/migrations/ tabelas em SQL puro, aplicadas em ordem
scripts/       migrar o banco e criar usuário
```

## Rodar localmente

```bash
cp .env.example .env          # preencha DATABASE_URL (e o resto, se quiser)
bun install
bun run db:migrate            # cria as tabelas
bun run user:create voce@email.com "Seu nome"   # pede a senha
bun run dev                   # http://localhost:3000
bun run test                  # testes das regras de negócio
```

## Publicar na VPS

O app roda com **imagem pronta**, marcada com o commit (`APP_TAG` no `.env`). O contêiner nunca baixa código nem compila.
Pasta na VPS: `/docker/meu-acessor` (`docker-compose.yml`, `.env`, `atualizar.sh`). Nome do projeto: `meu-acessor`.

- **Atualizar** (depois do push na `main` e do Actions verde): `sh /docker/meu-acessor/atualizar.sh`.
  Se a VPS não tiver acesso ao ghcr (pacote privado), o script compila a imagem uma vez na própria VPS.
- **Voltar versão:** `sh /docker/meu-acessor/atualizar.sh voltar`. Volta o app; migrações do banco não são desfeitas.
- **Script novo:** `wget -O /docker/meu-acessor/atualizar.sh https://raw.githubusercontent.com/vschaadt-cyber/meuacessor/main/deploy/atualizar.sh`
- **Ver o que aconteceu:** `docker compose ps` e `docker compose logs --tail 100 app`.
- **Reinício da VPS:** o serviço `meu-acessor.service` (`deploy/meu-acessor.service`) roda `docker compose up -d` no boot.
- **Se o app falhar:** tenta 5 vezes e para (`on-failure:5`). Corrija e rode `docker compose up -d`.

**Nunca** use `docker compose down -v` nem `docker volume prune`: apagam o banco e os backups.

## Backup e restauração

O serviço `backup` grava um dump por dia no volume `meu-acessor_backups` (guarda 14 dias).

```bash
cd /docker/meu-acessor
docker compose exec backup ls -l /backups                                   # ver os arquivos
docker compose exec backup pg_restore --list /backups/acessor-AAAA-MM-DD.dump   # validar

# restaurar (substitui os dados atuais):
docker compose stop app
docker compose exec db pg_dump -U acessor -Fc -f /tmp/antes.dump acessor    # cópia de segurança
docker compose cp db:/tmp/antes.dump ./antes-da-restauracao.dump
docker compose exec backup pg_restore -h db -U acessor -d acessor --clean --if-exists --single-transaction /backups/acessor-AAAA-MM-DD.dump
docker compose up -d
```

## Primeira instalação

```bash
mkdir -p /docker/meu-acessor && cd /docker/meu-acessor
wget https://raw.githubusercontent.com/vschaadt-cyber/meuacessor/main/deploy/atualizar.sh
wget https://raw.githubusercontent.com/vschaadt-cyber/meuacessor/main/docker-compose.yml
wget -O .env https://raw.githubusercontent.com/vschaadt-cyber/meuacessor/main/.env.example && chmod 600 .env
# preencha o .env e rode:
sh atualizar.sh
```
