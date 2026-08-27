-- =====================================================================
-- Migração 002: suporte a Gestor de Loja (auto-registo) e dados
-- completos da loja.
--
-- Motivo: o novo fluxo de registo (routes/auth.ts → /register-loja)
-- permite que um utilizador crie a própria loja e fique associado a
-- ela como gestor. Isto exige:
--   1. usuarios.armazem_id — liga um utilizador (gestor/operador) à
--      loja onde trabalha. Fica NULL para admin (vê todas as lojas)
--      e para cliente (associação feita à parte, numa fase futura).
--   2. armazens ganha os campos recolhidos no cadastro da loja
--      (endereco, tipo_loja, nif, nome_dono) — antes só tinha nome
--      e localizacao.
-- =====================================================================

ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS armazem_id INTEGER REFERENCES armazens(id);

ALTER TABLE armazens
    ADD COLUMN IF NOT EXISTS endereco   TEXT,
    ADD COLUMN IF NOT EXISTS tipo_loja  VARCHAR(50),
    ADD COLUMN IF NOT EXISTS nif        VARCHAR(50),
    ADD COLUMN IF NOT EXISTS nome_dono  VARCHAR(150);

CREATE INDEX IF NOT EXISTS idx_usuarios_armazem ON usuarios(armazem_id);
