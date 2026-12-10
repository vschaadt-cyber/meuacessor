-- Livro-caixa: contas, faturas, regras, categorias, lançamentos e recorrentes.
-- Cada linha pertence a um usuário (user_id); o app sempre filtra por ele.

CREATE TABLE fin_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bank','card')),
  name text NOT NULL,
  institution text,
  number text,
  default_entity text NOT NULL DEFAULT 'pessoal' CHECK (default_entity IN ('pessoal','archer','luminare')),
  balance numeric,
  available_balance numeric,
  swept_cash numeric,
  swept_cash_meta jsonb,
  credit_limit numeric,
  available_limit numeric,
  closing_day int,
  due_day int,
  origin text NOT NULL DEFAULT 'pluggy' CHECK (origin IN ('pluggy','manual')),
  external_id text,
  item_id text,
  active boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_accounts_external_uidx ON fin_accounts (user_id, external_id) WHERE external_id IS NOT NULL;
CREATE TRIGGER fin_accounts_updated_at BEFORE UPDATE ON fin_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES fin_accounts(id) ON DELETE CASCADE,
  reference_month text NOT NULL,
  closing_date date,
  due_date date,
  total numeric NOT NULL DEFAULT 0,
  paid boolean NOT NULL DEFAULT false,
  paid_at date,
  origin text NOT NULL DEFAULT 'pluggy' CHECK (origin IN ('pluggy','file','manual','projection')),
  external_id text,
  superseded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_bills_uidx ON fin_bills (user_id, account_id, reference_month, origin);
CREATE TRIGGER fin_bills_updated_at BEFORE UPDATE ON fin_bills FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug text NOT NULL,
  label text NOT NULL,
  color text NOT NULL DEFAULT '#64748b',
  icon text,
  group_key text NOT NULL DEFAULT 'outros' CHECK (group_key IN ('essencial','estilo_vida','financeiro','outros')),
  kind text NOT NULL DEFAULT 'expense' CHECK (kind IN ('expense','income')),
  counts_as_spending boolean NOT NULL DEFAULT true,
  monthly_budget numeric,
  is_system boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_categories_slug_uidx ON fin_categories (user_id, slug);
CREATE TRIGGER fin_categories_updated_at BEFORE UPDATE ON fin_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_key text NOT NULL,
  account_id uuid REFERENCES fin_accounts(id) ON DELETE CASCADE,
  priority int NOT NULL DEFAULT 100,
  entity text CHECK (entity IN ('pessoal','archer','luminare')),
  category text,
  clean_name text,
  active boolean NOT NULL DEFAULT true,
  sample text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_rules_uidx ON fin_rules (user_id, match_key, COALESCE(account_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE TRIGGER fin_rules_updated_at BEFORE UPDATE ON fin_rules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES fin_accounts(id) ON DELETE CASCADE,
  bill_id uuid REFERENCES fin_bills(id) ON DELETE SET NULL,
  date date NOT NULL,
  description_raw text,
  description text NOT NULL DEFAULT '',
  amount numeric NOT NULL, -- negativo = saída, positivo = entrada
  flow text NOT NULL DEFAULT 'expense' CHECK (flow IN ('expense','income','transfer','card_payment','investment')),
  category text NOT NULL DEFAULT 'outros',
  entity text NOT NULL DEFAULT 'pessoal' CHECK (entity IN ('pessoal','archer','luminare')),
  status text NOT NULL DEFAULT 'review' CHECK (status IN ('review','classified')),
  origin text NOT NULL CHECK (origin IN ('pluggy','file','manual','projection')),
  external_id text,
  reference_month text,
  installment_number int,
  total_installments int,
  rule_id uuid REFERENCES fin_rules(id) ON DELETE SET NULL,
  manual_fields text[] NOT NULL DEFAULT '{}',
  superseded boolean NOT NULL DEFAULT false,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_entries_external_uidx ON fin_entries (user_id, origin, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX fin_entries_active_idx ON fin_entries (user_id, superseded, date DESC);
CREATE INDEX fin_entries_month_idx ON fin_entries (user_id, reference_month);
CREATE TRIGGER fin_entries_updated_at BEFORE UPDATE ON fin_entries FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_recurring (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  description text NOT NULL,
  amount numeric NOT NULL,
  category text NOT NULL DEFAULT 'outros',
  entity text NOT NULL DEFAULT 'pessoal' CHECK (entity IN ('pessoal','archer','luminare')),
  due_day int NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  payment_method text NOT NULL DEFAULT 'boleto',
  match_key text,
  notes text,
  starts_on date NOT NULL DEFAULT current_date,
  ends_on date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER fin_recurring_updated_at BEFORE UPDATE ON fin_recurring FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fin_recurring_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recurring_id uuid NOT NULL REFERENCES fin_recurring(id) ON DELETE CASCADE,
  month text NOT NULL, -- AAAA-MM
  paid boolean NOT NULL DEFAULT false,
  paid_at date,
  amount numeric,
  entry_id uuid REFERENCES fin_entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_recurring_payments_uidx ON fin_recurring_payments (recurring_id, month);
CREATE TRIGGER fin_recurring_payments_updated_at BEFORE UPDATE ON fin_recurring_payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
