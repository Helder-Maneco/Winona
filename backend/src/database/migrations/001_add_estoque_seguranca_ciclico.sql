-- =====================================================================
-- Migração 001: separa "estoque de segurança" e "estoque cíclico" de
-- estoque_maximo/estoque_minimo.
--
-- Motivo: estoque_maximo/estoque_minimo já são usados no sentido
-- clássico (capacidade máxima / ponto de reposição) na página de
-- Produtos e nos alertas de ruptura/excesso. A fórmula de Capital
-- Imobilizado / Excesso Crítico (inteligencia.ts, produtos.ts /alertas)
-- reaproveitava esses MESMOS campos com um significado diferente
-- ("Estoque de Segurança" e "Estoque Cíclico"), o que gerava
-- classificações erradas sempre que os dois sentidos divergiam.
--
-- Esta migração cria colunas dedicadas e faz backfill com os valores
-- actuais de estoque_maximo/estoque_minimo, para que a fórmula de
-- excesso continue a funcionar com os mesmos números até alguém
-- ajustar os novos campos manualmente.
-- =====================================================================

ALTER TABLE produtos
    ADD COLUMN IF NOT EXISTS estoque_seguranca INTEGER DEFAULT 0,
    ADD COLUMN IF NOT EXISTS estoque_ciclico    INTEGER DEFAULT 0;

UPDATE produtos
SET estoque_seguranca = estoque_maximo,
    estoque_ciclico    = estoque_minimo
WHERE estoque_seguranca = 0 AND estoque_ciclico = 0;
