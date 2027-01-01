-- Contas fixas: chave Pix, valor que muda todo mês e código do boleto do mês. Migração ADITIVA.
ALTER TABLE fin_recurring ADD COLUMN amount_varies boolean NOT NULL DEFAULT false;
ALTER TABLE fin_recurring ADD COLUMN payment_key text;
ALTER TABLE fin_recurring_payments ADD COLUMN boleto_code text;
-- paid nulo = só o valor/boleto do mês foi informado; o pagamento segue reconhecido pelo banco.
ALTER TABLE fin_recurring_payments ALTER COLUMN paid DROP NOT NULL;
ALTER TABLE fin_recurring_payments ALTER COLUMN paid DROP DEFAULT;
