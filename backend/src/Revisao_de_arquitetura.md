Guia de Implementação: Controle de Acesso por Perfil e Escopo (Admin vs. Gestor)

Este documento descreve como implementar a separação de permissões entre Admin (acesso global) e Gestor (acesso restrito à própria loja) em um único banco de dados e uma única sessão, de maneira segura e sem quebrar funcionalidades já existentes.

1. Visão Geral da Arquitetura

Em vez de criar múltiplos bancos de dados ou tentar isolar sessoes, a abordagem recomendada baseia-se em Multitenancy por Coluna (Shared Database, Shared Schema).

Admin: Possui permissões totais. O sistema não restringe consultas por loja_id.

Gestor: Possui permissões restritas. Todas as consultas ao banco de dados aplicam obrigatoriamente um filtro por loja_id.

2. Modelagem do Banco de Dados

Para aplicar essa regra sem reestruturar todo o banco, adicione/ajuste os relacionamentos fundamentais.

```sql
Tabela usuarios

ALTER TABLE usuarios 
ADD COLUMN perfil VARCHAR(20) DEFAULT 'GESTOR', -- 'ADMIN' ou 'GESTOR'
ADD COLUMN loja_id INT NULL,
ADD CONSTRAINT fk_usuarios_lojas FOREIGN KEY (loja_id) REFERENCES lojas(id);
```

Nota: Para utilizadores com perfil ADMIN, o campo loja_id pode permanecer NULL (já que ele não pertence a apenas uma loja).

Tabelas de Negócio (ex: produtos, vendas, pedidos)

Todas as entidades que pertencem a uma loja devem possuir a coluna loja_id.

```sql
ALTER TABLE produtos 
ADD COLUMN loja_id INT NOT NULL,
ADD CONSTRAINT fk_produtos_lojas FOREIGN KEY (loja_id) REFERENCES lojas(id);
```

3. Fluxo de Autenticação e Sessão

A sessão (ou payload do token JWT) deve armazenar o mínimo necessário de dados de identidade e escopo no momento do login.

```ts
Payload do Token / Objeto da Sessão

{
  "usuario_id": 102,
  "nome": "João Gestor",
  "perfil": "GESTOR",
  "loja_id": 5
}


Para o Administrador:

{
  "usuario_id": 1,
  "nome": "Carlos Admin",
  "perfil": "ADMIN",
  "loja_id": null
}
```

4. Lógica no Backend (Sem quebrar o sistema)

O segredo para não quebrar funcionalidades existentes é centralizar a regra de filtragem na camada de repositório/serviço do backend ou utilizar Middlewares.

Exemplo de Lógica de Consulta (Pseudo-código)

```ts
async function listarProdutos(usuarioLogado, filtros) {
  let query = "SELECT * FROM produtos WHERE 1=1";
  let params = [];

  // Se for GESTOR, força a restrição de loja
  if (usuarioLogado.perfil === 'GESTOR') {
    query += " AND loja_id = ?";
    params.push(usuarioLogado.loja_id);
  } 
  // Se for ADMIN e ele passou um filtro de loja específico na busca
  else if (usuarioLogado.perfil === 'ADMIN' && filtros.loja_id) {
    query += " AND loja_id = ?";
    params.push(filtros.loja_id);
  }

  return await db.query(query, params);
}
```

5. Passos para Migrar sem Quebrar o Sistema Atual

Para garantir que o sistema continue a funcionar durante o desenvolvimento, siga este plano em 5 fases:

Fase 1: Preparação de Dados (Migrations)

Adicione as colunas perfil e loja_id às tabelas.

Defina um valor padrão temporário ou preencha os dados existentes vinculando os registros atuais a uma loja principal (ex: loja_id = 1).

Fase 2: Atualização do Login

Ajuste o endpoint de login para retornar o perfil e o loja_id junto com a sessão/JWT.

Fase 3: Refatoração das Consultas (Backend)

Atualize os métodos de busca/listagem para aceitarem o contexto do utilizador autenticado (req.user).

Adicione a condicional de verificação do perfil === 'GESTOR'.

Fase 4: Proteção nas Operações de Escrita (POST/PUT/DELETE)

Garanta que ao criar um registro (ex: cadastrar produto), o loja_id seja preenchido automaticamente com o loja_id da sessão do Gestor.

Impeça que um Gestor edite ou remova um registro cujo loja_id seja diferente do seu.

Fase 5: Ajustes de Interface (Frontend)

No painel do Gestor: Ocultar seletores de loja (a interface já assume a loja dele).

No painel do Admin: Adicionar um menu suspenso (Dropdown) permitindo que o Admin escolha qual loja deseja visualizar ou se quer ver os dados consolidados de todas.

6. Boas Práticas de Segurança

Nunca confie no Frontend: Não dependa de parâmetros enviados pelo cliente (ex: query.loja_id) para validar a loja de um Gestor. Use sempre o valor extraído com segurança da sessão/token do backend.

Validação de Pertencimento: Em operações de edição (UPDATE), valide no WHERE tanto o ID do recurso quanto o loja_id.

```sql
UPDATE produtos SET preco = 50.00 WHERE id = 12 AND loja_id = 5;
```
