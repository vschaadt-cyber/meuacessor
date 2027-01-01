-- Fase 2: conector do Claude (servidor MCP com OAuth), rascunhos de pagamento e lembretes.
-- Migração ADITIVA. Segredos (códigos e tokens) ficam só como hash SHA-256.

-- Clientes registrados dinamicamente (RFC 7591). Só aceitam os endereços de retorno do Claude.
CREATE TABLE mcp_clients (
  id text PRIMARY KEY,
  name text NOT NULL,
  redirect_uris text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Pedido de autorização mostrado na tela de consentimento (uso único, poucos minutos).
CREATE TABLE mcp_auth_requests (
  id_hash text PRIMARY KEY,
  csrf_hash text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES mcp_clients(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  state text,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL
);

-- Uma autorização do dono = uma conexão. Revogar a linha invalida tudo que saiu dela.
CREATE TABLE mcp_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES mcp_clients(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

CREATE TABLE mcp_codes (
  code_hash text PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  redirect_uri text NOT NULL,
  code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE mcp_tokens (
  token_hash text PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('access','refresh')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz -- refresh já trocado: usar de novo revoga a conexão
);
CREATE INDEX mcp_tokens_grant_idx ON mcp_tokens (grant_id);

-- Registro das chamadas. Nunca guarda argumentos, respostas nem tokens.
CREATE TABLE mcp_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  grant_id uuid REFERENCES mcp_grants(id) ON DELETE SET NULL,
  action text NOT NULL, -- método ou nome da ferramenta
  outcome text NOT NULL CHECK (outcome IN ('ok','error','limited')),
  duration_ms int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mcp_calls_user_idx ON mcp_calls (user_id, created_at DESC);

-- Rascunhos de pagamento: só anotação. Não existe aprovação nem execução no sistema.
CREATE TABLE mcp_payment_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payee text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  due_date date,
  method text NOT NULL DEFAULT 'outro' CHECK (method IN ('pix','boleto','ted','outro')),
  note text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','discarded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  discarded_at timestamptz
);

-- Lembretes: viram aviso no app na data.
CREATE TABLE fin_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  remind_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fin_reminders_user_idx ON fin_reminders (user_id, remind_on);

-- Amplia os tipos de aviso (os antigos continuam válidos).
ALTER TABLE fin_notices DROP CONSTRAINT fin_notices_kind_check;
ALTER TABLE fin_notices ADD CONSTRAINT fin_notices_kind_check
  CHECK (kind IN ('budget_limit','save_goal','sync_failed','month_close','reminder'));

-- Registro de cliente só é aceito enquanto o dono deixa a janela aberta.
CREATE TABLE mcp_registration (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  open_until timestamptz NOT NULL
);

-- Aparelhos que já entraram com senha: o limite de tentativas por email não os bloqueia.
CREATE TABLE login_devices (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
