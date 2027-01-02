-- Aviso de falta de dinheiro e fatura do Bradesco.

-- Os tipos de aviso são controlados pelo código (NoticeKind); a lista fixa aqui fazia cada
-- recurso novo depender do outro.
ALTER TABLE fin_notices DROP CONSTRAINT IF EXISTS fin_notices_kind_check;
ALTER TABLE fin_notices ADD CONSTRAINT fin_notices_kind_check CHECK (kind <> '');

-- O Bradesco debita a fatura como "GASTOS CARTAO DE CREDITO": contava as compras duas vezes.
UPDATE fin_entries SET flow = 'card_payment', status = 'classified'
WHERE flow = 'expense' AND origin = 'pluggy'
  AND upper(coalesce(description_raw, description)) ~ '^GASTOS CART(A|Ã)O DE CR(E|É)DITO'
  AND NOT ('flow' = ANY(manual_fields));
