-- Login com Google: guarda o id estável da conta Google ligada ao usuário.
ALTER TABLE users ADD COLUMN google_sub text UNIQUE;
