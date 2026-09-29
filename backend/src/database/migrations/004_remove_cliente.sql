-- =====================================================================
-- Migração 004: perfil "cliente" removido do fluxo de registo.
--
-- Motivo: deixa de existir cliente - Quem se regista fica sempre
--'pendente' ate o admin atribuir como gestor (veja na migracao 003)
-- Um cliente nao ve a loja nem tem acesso ao sistema.
-- Nota: O Postgres nao tem "DROP Value" para enums - so "add value".
-- para remover um valor eh preciso recriar o tipo e trocar a coluna.
-- Ao contrario da 003, esta migracao PODE correr dentro de uma transaccao (RENAME/CREATE/DROP TYPE nao tem essa limitacao).
-- =====================================================================

BEGIN;
--1. trva de seguncao: so continua se nao houver ninguem com perfil = 'cliente' por atribuir/migrar primeiro.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM usuarios WHERE perfil = 'cliente') THEN
	RAISE EXCEPTION 'SET perfil = ''pendente'', armazem_id = NULL WHERE perfil = ''cliente'')';
    END IF;
END $$ LANGUAGE plpgsql;

--2 renomeia o tipo de actual para tirar do caminho
ALTER TYPE perfil_tipo RENAME TO perfil_tipo_old;

--3 Criar o tipo novo, sem cliente
CREATE TYPE perfil_tipo AS ENUM ('admin', 'gestor', 'operador', 'pendente');

--4 Migrar a coluna para o tipo novo 
ALTER TABLE usuarios
       ALTER COLUMN perfil TYPE perfil_tipo USING perfil::text::perfil_tipo;

--5 Apagar o tipo antigo
DROP TYPE perfil_tipo_old;

COMMIT;
