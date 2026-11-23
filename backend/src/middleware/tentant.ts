import { Response } from 'express';
import { AuthRequest } from './auth';
/*
Resultado do filtro de loja (tenant) para o utilizador do pedido:
  - 'todas'   → admin sem loja aberta, vê tudo, sem WHERE armazem_id nenhum
  - 'loja'    → gestor/operador (armazem_id do token) ou admin com uma
                 loja aberta (header X-Armazem-Id), filtra por armazem_id
  - 'nenhuma' → sem loja atribuída (não devia lá chegar, mas se chegar
                 por um pedido directo à API, NUNCA deve ver "tudo")
 
 - Um único `null` para os dois últimos casos seria perigoso — é fácil
  esquecer de distinguir "admin, sem filtro" de "sem loja, não filtrar
  nada" e acabar a devolver tudo a quem não devia ver nada.
 */

export type FiltroLoja =
    | { tipo: 'todas' }
    | { tipo: 'loja'; armazem_id: number }
    | { tipo: 'nenhuma' };

export function filtroLoja(req: AuthRequest): FiltroLoja 
{
    if (!req.user) return { tipo: 'nenhuma' };

    if (req.user.perfil === 'admin') {
        // O admin "abre" a loja de um gestor escolhendo-a no menu lateral;
        // o frontend envia o id no header X-Armazem-Id. Sem header (ou com
        // um valor inválido) continua a ver todas as lojas.
        // IMPORTANTE: este header só é lido para o admin. Para gestor/operador
        // é ignorado — o armazem_id deles vem sempre do token, nunca do cliente.
        const escolhida = Number(req.header('x-armazem-id'));
        if (Number.isInteger(escolhida) && escolhida > 0) {
            return { tipo: 'loja', armazem_id: escolhida };
        }
        return { tipo: 'todas' };
    }
    if (req.user.armazem_id) return { tipo: 'loja', armazem_id: req.user.armazem_id };
    return { tipo: 'nenhuma' };
}

/*
  Responde 403 e devolve true se o filtro for 'nenhuma' — usar logo no
  início do handler: `if (bloquearSemLoja(filtro, res)) return;`
 */
export function BloquearSemLoja(filtro: FiltroLoja, res: Response): boolean {
    if (filtro.tipo === 'nenhuma') {
        res.status(403).json({ error: 'A sua conta ainda não está associada a nenhuma loja' });
        return true;
    }
    return false;
}
