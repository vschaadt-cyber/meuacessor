-- Secretária: compromissos, pendências e recados da vida pessoal. Migração ADITIVA.
-- Guarda só a anotação curta. Conversas do WhatsApp nunca são copiadas para cá.
CREATE TABLE life_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('compromisso','pendencia','recado')),
  title text NOT NULL,
  detail text NOT NULL DEFAULT '',
  person text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT 'pessoal' CHECK (area IN ('pessoal','trabalho')),
  due_on date,
  due_time time,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')),
  origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','claude','whatsapp')),
  -- id da mensagem que deu origem: a mesma mensagem nunca vira duas anotações, nem depois de descartada
  source_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (kind <> 'compromisso' OR due_on IS NOT NULL),
  CHECK (due_time IS NULL OR due_on IS NOT NULL)
);
CREATE UNIQUE INDEX life_items_source_uidx ON life_items (user_id, source_key) WHERE source_key IS NOT NULL;
CREATE INDEX life_items_open_idx ON life_items (user_id, due_on) WHERE status = 'open';
