# Meu Acessor

Controle financeiro pessoal e das empresas (Pessoal, Archer e Luminare): contas, cartões,
faturas, gastos por categoria, receitas, contas do mês e recorrentes. Os dados bancários
chegam pela [Pierre Finance](https://docs.pierre.finance) (Open Finance) ou por importação de fatura em PDF.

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

```bash
git clone https://github.com/vschaadt-cyber/meuacessor && cd meuacessor
cp .env.example .env          # preencha APP_DOMAIN, POSTGRES_PASSWORD, PIERRE_API_KEY...
docker compose up -d --build  # sobe banco e app (já migra); o Traefik cuida do HTTPS
docker compose exec app node scripts/create-user.mjs voce@email.com "Seu nome"
```

Para atualizar: `git pull && docker compose up -d --build`. Os backups do banco ficam em `./backups`.
