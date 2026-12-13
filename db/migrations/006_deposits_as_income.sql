-- Depósitos em cheque/dinheiro passam a contar como receita (decisão de 13/12/2026).
-- Não mexe em lançamentos cujo tipo foi alterado à mão.
UPDATE fin_entries
SET flow = 'income', status = 'review'
WHERE flow = 'transfer'
  AND amount > 0
  AND superseded = false
  AND upper(coalesce(description_raw, description)) ~ '^DEP\.?\s*(CHEQUE|DINHEIRO)'
  AND NOT ('flow' = ANY(manual_fields));
