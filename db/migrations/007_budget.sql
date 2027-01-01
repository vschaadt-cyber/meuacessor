-- Orçamento pessoal (fase 1): metas, poupança, avisos e controle do agendador.
-- Migração ADITIVA: só cria colunas/tabelas e marca os cartões Porto já existentes.

-- Conta fora do orçamento pessoal (ex.: cartão Porto, usado e pago pelas lojas).
ALTER TABLE fin_accounts ADD COLUMN IF NOT EXISTS in_personal_budget boolean NOT NULL DEFAULT true;

UPDATE fin_accounts SET in_personal_budget = false
WHERE kind = 'card' AND (coalesce(institution, '') || ' ' || name) ~* '\mporto\M';

-- Cartão Porto novo já entra fora. Só no INSERT: o que o dono mudar depois é preservado.
CREATE OR REPLACE FUNCTION fin_accounts_budget_default() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'card' AND (coalesce(NEW.institution, '') || ' ' || NEW.name) ~* '\mporto\M' THEN
    NEW.in_personal_budget = false;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER fin_accounts_budget_default BEFORE INSERT ON fin_accounts
  FOR EACH ROW EXECUTE FUNCTION fin_accounts_budget_default();

-- Metas e preferências (uma linha por usuário; o app cria se faltar).
-- O teto por categoria continua em fin_categories.monthly_budget.
CREATE TABLE fin_budget_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  monthly_income numeric NOT NULL DEFAULT 12000 CHECK (monthly_income >= 0),
  spending_limit numeric NOT NULL DEFAULT 8000 CHECK (spending_limit > 0),
  savings_goal numeric NOT NULL DEFAULT 4000 CHECK (savings_goal >= 0),
  salary_account_id uuid REFERENCES fin_accounts(id) ON DELETE SET NULL, -- null = contas Sicoob
  salary_match text,                                  -- trecho da descrição do salário
  salary_min_amount numeric NOT NULL DEFAULT 3000 CHECK (salary_min_amount >= 0),
  sync_enabled boolean NOT NULL DEFAULT true,
  sync_hour int NOT NULL DEFAULT 6 CHECK (sync_hour BETWEEN 0 AND 23), -- hora de São Paulo
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER fin_budget_settings_updated_at BEFORE UPDATE ON fin_budget_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO fin_budget_settings (user_id) SELECT id FROM users ON CONFLICT (user_id) DO NOTHING;

-- Dinheiro guardado. A varredura automática do Sicoob nunca entra aqui.
-- Positivo = guardou; negativo = retirou. "Desfazer" muda o status, não apaga.
CREATE TABLE fin_savings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date date NOT NULL,
  amount numeric NOT NULL CHECK (amount <> 0),
  entry_id uuid REFERENCES fin_entries(id) ON DELETE SET NULL,
  origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','auto')),
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','dismissed')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_savings_entry_uidx ON fin_savings (user_id, entry_id) WHERE entry_id IS NOT NULL;
CREATE INDEX fin_savings_date_idx ON fin_savings (user_id, date);
CREATE TRIGGER fin_savings_updated_at BEFORE UPDATE ON fin_savings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Avisos. dedupe_key impede repetir; dispensado ou resolvido continua guardado.
CREATE TABLE fin_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('budget_limit','save_goal','sync_failed','month_close')),
  dedupe_key text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,  -- o dono fechou
  resolved_at timestamptz    -- deixou de valer (guardou, sincronizou, aviso substituído)
);
CREATE UNIQUE INDEX fin_notices_dedupe_uidx ON fin_notices (user_id, dedupe_key);
CREATE UNIQUE INDEX fin_notices_sync_open_uidx ON fin_notices (user_id) WHERE kind = 'sync_failed' AND resolved_at IS NULL;
CREATE INDEX fin_notices_open_idx ON fin_notices (user_id, created_at DESC) WHERE dismissed_at IS NULL AND resolved_at IS NULL;

-- Trava do agendador: uma linha por tarefa e dia (São Paulo), à prova de reinício e de vários processos.
CREATE TABLE fin_job_runs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job text NOT NULL,
  run_date date NOT NULL,
  attempts int NOT NULL DEFAULT 1,
  ok boolean,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  PRIMARY KEY (user_id, job, run_date)
);
