import pool from '../config/dataconnection';

async function testarAlertas()
{
    try 
    {
        console.log('\n🔄 A testar alerta de VALIDADE (≤ 60 dias)...\n');

        const validade = await pool.query(`
            SELECT DISTINCT ON (m.produto_id)
                p.id, p.nome, p.ume, p.quantidade_atual,
                m.data_validade,
                (m.data_validade - CURRENT_DATE) AS dias_restantes,
                CASE
                    WHEN m.data_validade < CURRENT_DATE THEN 'vencido'
                    WHEN m.data_validade <= CURRENT_DATE + INTERVAL '60 days' THEN 'a_vencer'
                END AS status_validade
            FROM movimentacoes m
            JOIN produtos p ON p.id = m.produto_id
            WHERE m.tipo = 'entrada'
              AND m.data_validade IS NOT NULL
              AND m.data_validade <= CURRENT_DATE + INTERVAL '60 days'
              AND p.ativo = true
              AND p.quantidade_atual > 0
            ORDER BY m.produto_id, m.data_validade ASC
        `);

        console.log(`✓ Encontrados: ${validade.rowCount} produto(s)`);
        console.table(validade.rows);

        console.log('\n🔄 A testar alerta de SEM MOVIMENTAÇÃO (> 90 dias)...\n');

        const semMov = await pool.query(`
            SELECT
                p.id, p.nome, p.ume, p.quantidade_atual,
                p.preco_venda,
                MAX(m.data) AS ultima_movimentacao,
                (CURRENT_DATE - MAX(m.data)::date) AS dias_parado
            FROM produtos p
            LEFT JOIN movimentacoes m ON m.produto_id = p.id
            WHERE p.ativo = true
              AND p.quantidade_atual > 0
            GROUP BY p.id, p.nome, p.ume, p.quantidade_atual, p.preco_venda
            HAVING MAX(m.data) < NOW() - INTERVAL '90 days'
                OR MAX(m.data) IS NULL
            ORDER BY dias_parado DESC NULLS FIRST
        `);

        console.log(`✓ Encontrados: ${semMov.rowCount} produto(s)`);
        console.table(semMov.rows);

    } catch (error) {
        console.error('❌ Erro ao testar alertas:', error);
    } finally {
        await pool.end();
    }
}

testarAlertas();
