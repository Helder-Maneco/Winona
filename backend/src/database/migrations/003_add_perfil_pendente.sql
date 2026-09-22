-- =====================================================================
-- Migração 003: perfil "pendente" para o novo fluxo de registo.
--
-- Motivo: deixa de existir auto-registo como gestor (com criação de
-- loja) nem perfil "cliente". Agora qualquer pessoa que se regista
-- fica com perfil 'pendente' e sem loja (armazem_id NULL), até o
-- admin a atribuir a uma loja como gestor (routes/lojas.ts).
-- =====================================================================

ALTER TYPE perfil_tipo ADD VALUE IF NOT EXISTS 'pendente';
