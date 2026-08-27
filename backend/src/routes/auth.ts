import { Request, Response, Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import pool from '../config/dataconnection';
import config from '../config/env';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: { error: 'Pedido recusado.' },
    standardHeaders: true,
    legacyHeaders: false,
})

// Opções do cookie do token — httpOnly pra JS não conseguir ler (protege contra XSS),
// secure fora de dev (só viaja em HTTPS), sameSite strict (mitiga CSRF).
function cookieOptionsToken() {
    return {
        httpOnly: true,
        secure: config.server.env !== 'development',
        sameSite: 'strict' as const,
        maxAge: 1000 * 60 * 60 * 24 * 7 // 7 dias — ajusta se o expiresIn do JWT for diferente
    };
}

function assinarToken(utilizador: { id: number; email: string; perfil: string; armazem_id: number | null }) {
    const jwtOptions: SignOptions = { expiresIn: config.jwt.expiresIn as SignOptions['expiresIn'] };
    return jwt.sign(
        { id: utilizador.id, email: utilizador.email, perfil: utilizador.perfil, armazem_id: utilizador.armazem_id },
        config.jwt.secret,
        jwtOptions
    );
}

//=====================
// POST /api/v1/auth/register
// Só para clientes — conta simples, sem loja associada.
// Para gestores (que criam loja), usar /register-loja.
//=====================

router.post('/register', authLimiter, async (req: Request, res: Response): Promise<void> => {
    const { nome, email, senha } = req.body;

    if (!nome || !email || !senha) {
        res.status(400).json({ error: 'Todos os campos são obrigatórios' });
        return;
    }

    try {
        const existente = await pool.query('SELECT id FROM usuarios WHERE email = $1', [email]);
        if (existente.rows.length > 0) {
            res.status(409).json({ error: 'Email já registado' });
            return;
        }

        const senhaHash = await bcrypt.hash(senha, 10);

        const resultado = await pool.query(
            `INSERT INTO usuarios (nome, email, senha, perfil, armazem_id)
             VALUES ($1, $2, $3, 'cliente', NULL)
             RETURNING id, nome, email, perfil, armazem_id, criado_em`,
            [nome, email, senhaHash]
        );

        const utilizador = resultado.rows[0];
        const token = assinarToken(utilizador);

        res.cookie('token', token, cookieOptionsToken());
        res.status(201).json({ utilizador, token });

    } catch (error) {
        console.error('Erro no register:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

//=====================
// POST /api/v1/auth/register-loja
// Cria a loja (armazens) e o utilizador gestor associado a ela,
// numa única transacção. Só usado no fluxo "Gestor" do ecrã "Quem é você".
//=====================

router.post('/register-loja', authLimiter, async (req: Request, res: Response): Promise<void> => {
    const { nome, email, senha, armazem } = req.body;

    if (!nome || !email || !senha) {
        res.status(400).json({ error: 'Nome, email e senha são obrigatórios' });
        return;
    }

    if (!armazem || !armazem.nome || !armazem.nif || !armazem.tipo_loja || !armazem.endereco || !armazem.nome_dono) {
        res.status(400).json({ error: 'Todos os dados da loja são obrigatórios' });
        return;
    }

    const cliente = await pool.connect();

    try {
        const existente = await cliente.query('SELECT id FROM usuarios WHERE email = $1', [email]);
        if (existente.rows.length > 0) {
            res.status(409).json({ error: 'Email já registado' });
            return;
        }

        await cliente.query('BEGIN');

        // 1. Cria a loja
        const resultadoLoja = await cliente.query(
            `INSERT INTO armazens (nome, endereco, tipo_loja, nif, nome_dono)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id`,
            [armazem.nome, armazem.endereco, armazem.tipo_loja, armazem.nif, armazem.nome_dono]
        );
        const armazemId = resultadoLoja.rows[0].id;

        // 2. Cria o utilizador gestor, já associado à loja recém-criada
        const senhaHash = await bcrypt.hash(senha, 10);

        const resultadoUtilizador = await cliente.query(
            `INSERT INTO usuarios (nome, email, senha, perfil, armazem_id)
             VALUES ($1, $2, $3, 'gestor', $4)
             RETURNING id, nome, email, perfil, armazem_id, criado_em`,
            [nome, email, senhaHash, armazemId]
        );

        await cliente.query('COMMIT');

        const utilizador = resultadoUtilizador.rows[0];
        const token = assinarToken(utilizador);

        res.cookie('token', token, cookieOptionsToken());
        res.status(201).json({ utilizador, token });

    } catch (error) {
        await cliente.query('ROLLBACK');
        console.error('Erro no register-loja:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    } finally {
        cliente.release();
    }
});

//=====================
// POST /api/v1/auth/login
//=====================

router.post('/login', authLimiter, async (req: Request, res: Response): Promise<void> => {
    const { email, senha } = req.body;

    if (!email || !senha) {
        res.status(400).json({ error: 'Email e senha são obrigatórios' });
        return;
    }

    try {
        const resultado = await pool.query(
            'SELECT id, nome, email, senha, perfil, armazem_id, ativo FROM usuarios WHERE email = $1',
            [email]
        );

        const utilizador = resultado.rows[0];

        if (!utilizador) {
            res.status(401).json({ error: 'Credenciais inválidas' });
            return;
        }

        if (!utilizador.ativo) {
            res.status(403).json({ error: 'Conta desactivada' });
            return;
        }

        const senhaCorrecta = await bcrypt.compare(senha, utilizador.senha);

        if (!senhaCorrecta) {
            res.status(401).json({ error: 'Credenciais inválidas' });
            return;
        }

        const token = assinarToken(utilizador);

        // Nunca devolver a senha na resposta
        const { senha: _, ...utilizadorSemSenha } = utilizador;

        res.cookie('token', token, cookieOptionsToken());
        res.json({ utilizador: utilizadorSemSenha, token });

    } catch (error) {
        console.error('Erro no login:', error);
        res.status(500).json({ error: 'Erro' });
    }
});

//=====================
// POST /api/v1/auth/logout
//=====================

router.post('/logout', (_req: Request, res: Response): void => {
    res.clearCookie('token', {
        httpOnly: true,
        secure: config.server.env !== 'development',
        sameSite: 'strict'
    });
    res.json({ mensagem: 'Sessão terminada' });
});

//=====================
// GET /api/v1/auth/me
//=====================

router.get('/me', authLimiter, authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const resultado = await pool.query(
            'SELECT id, nome, email, perfil, armazem_id, criado_em FROM usuarios WHERE id = $1',
            [req.user!.id]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({ error: 'Utilizador não encontrado' });
            return;
        }

        res.json(resultado.rows[0]);

    } catch (error) {
        console.error('Erro no /me:', error);
        res.status(500).json({ error: 'Erro interno do servidor' });
    }
});

export default router;
