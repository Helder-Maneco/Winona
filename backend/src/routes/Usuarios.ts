import { Response, Router } from 'express';
import pool from '../config/dataconnection';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';

const router = Router();

router.use(authenticate);

//=====================
// GET /api/v1/usuarios/pendentes
// Lista utilizadores registados que ainda não foram atribuídos a
// nenhuma loja — usado no dropdown do admin ao criar/editar uma loja.
//=====================

router.get('/pendentes', authorize('admin'), async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
        const resultado = await pool.query(
            `SELECT id, nome, email, criado_em
             FROM usuarios
             WHERE perfil = 'pendente' AND ativo = true
             ORDER BY criado_em ASC`
        );
        res.json(resultado.rows);
    } catch (error) {
        console.error('Erro ao listar utilizadores pendentes:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
