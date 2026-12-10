-- Cópia bruta do que vem da Pluggy (Open Finance). O app normaliza daqui para fin_*.

CREATE TABLE pluggy_accounts (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  type text,
  subtype text,
  name text,
  number text,
  balance numeric,
  credit_limit numeric,
  raw jsonb,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pluggy_bills (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  closing_date date,
  due_date date,
  total_amount numeric,
  raw jsonb,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pluggy_transactions (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  date date NOT NULL,
  purchase_date date,
  description text,
  amount numeric NOT NULL,
  type text,
  status text,
  category text,
  operation_type text,
  bill_id text,
  bill_forecast text,
  installment_number int,
  total_installments int,
  raw jsonb,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pluggy_transactions_account_idx ON pluggy_transactions (user_id, account_id, date);

CREATE TABLE pluggy_investments (
  id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  provider_type text,
  provider_subtype text,
  name text,
  balance numeric,
  normalized_kind text NOT NULL DEFAULT 'investment',
  normalized_reason jsonb,
  raw jsonb,
  synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pluggy_sync_runs (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  ok boolean,
  error text,
  counts jsonb
);
CREATE INDEX pluggy_sync_runs_user_idx ON pluggy_sync_runs (user_id, started_at DESC);
