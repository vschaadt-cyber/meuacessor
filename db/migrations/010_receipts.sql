-- Notinhas (NFC-e/cupom) registradas por foto. Migração ADITIVA.
-- A nota detalha um gasto: nunca soma sozinha. O gasto é o lançamento ligado em entry_id.
-- Sem CPF nem nome do consumidor.
CREATE TABLE fin_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_key text CHECK (access_key ~ '^[0-9]{44}$'),
  merchant text NOT NULL,
  issued_on date NOT NULL,
  total numeric NOT NULL CHECK (total > 0),
  payment text NOT NULL CHECK (payment IN ('credito','debito','pix','dinheiro','outro')),
  installments int NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 48),
  items jsonb NOT NULL DEFAULT '[]',
  category text,
  entity text CHECK (entity IN ('pessoal','archer','luminare')),
  -- nulo = esperando o lançamento chegar do banco
  entry_id uuid REFERENCES fin_entries(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fin_receipts_key_uidx ON fin_receipts (user_id, access_key) WHERE access_key IS NOT NULL;
CREATE UNIQUE INDEX fin_receipts_entry_uidx ON fin_receipts (entry_id) WHERE entry_id IS NOT NULL;
CREATE INDEX fin_receipts_user_idx ON fin_receipts (user_id, issued_on DESC);
