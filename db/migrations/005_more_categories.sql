-- Categorias padrão novas (usadas pelo mapeamento das categorias do banco).
-- Só entram para quem já tem categorias; contas novas recebem tudo no primeiro acesso.
INSERT INTO fin_categories (user_id, slug, label, color, icon, group_key, sort_order)
SELECT u.user_id, c.slug, c.label, c.color, c.icon, c.grp, c.ord
FROM (SELECT DISTINCT user_id FROM fin_categories) u
CROSS JOIN (VALUES
  ('compras', 'Compras', '#f97316', 'ShoppingBag', 'estilo_vida', 110),
  ('cat_compras_roupas', 'Roupas', '#d946ef', 'Shirt', 'estilo_vida', 120),
  ('viagem', 'Viagem', '#0284c7', 'Plane', 'estilo_vida', 130),
  ('pets', 'Pets', '#a16207', 'PawPrint', 'estilo_vida', 140),
  ('servicos', 'Serviços', '#475569', 'Wrench', 'essencial', 150),
  ('filhos', 'Filhos', '#f472b6', 'Baby', 'essencial', 160),
  ('tarifas', 'Tarifas e juros', '#b91c1c', 'Receipt', 'financeiro', 170),
  ('doacoes', 'Doações', '#16a34a', 'HandHeart', 'outros', 180),
  ('ajustes', 'Estornos e ajustes', '#94a3b8', 'Undo2', 'financeiro', 190)
) AS c(slug, label, color, icon, grp, ord)
ON CONFLICT (user_id, slug) DO NOTHING;
