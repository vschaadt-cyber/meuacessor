-- Fase 3: Google Agenda e Drive. Migração ADITIVA.

-- Autorização separada do login. O refresh token fica cifrado (AES-256-GCM); a chave vem do
-- ambiente (GOOGLE_TOKEN_KEY) e não está no banco nem no dump. Desconectar apaga o token;
-- o id do calendário fica para a reconexão não criar outro.
CREATE TABLE google_connections (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_enc text,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','revoked','disconnected')),
  calendar_id text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  last_sync_at timestamptz,
  sync_started_at timestamptz,               -- trava: uma sincronização por vez
  sync_pending boolean NOT NULL DEFAULT false -- pediram outra enquanto rodava
);

-- Mapa do que o app criou no Google (eventos, pastas e arquivos): é o que evita duplicar.
CREATE TABLE google_items (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key text NOT NULL,
  google_id text NOT NULL,
  hash text NOT NULL DEFAULT '',
  month text,
  PRIMARY KEY (user_id, key)
);

-- Pedido de autorização em andamento (uso único, 10 minutos). Só o hash do state.
CREATE TABLE google_oauth_states (
  state_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

-- Amplia os tipos de aviso (os antigos continuam válidos).
ALTER TABLE fin_notices DROP CONSTRAINT fin_notices_kind_check;
ALTER TABLE fin_notices ADD CONSTRAINT fin_notices_kind_check
  CHECK (kind IN ('budget_limit','save_goal','sync_failed','month_close','reminder','google_failed'));
