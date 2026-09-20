✅implementando:

- Migração 003_add_perfil_pendente.sql (adiciona pendente ao enum)
auth.ts: /register cria sempre pendente; /register-loja removido

- Novo routes/usuarios.ts: GET /api/v1/usuarios/pendentes (admin-only)
    1. server.ts: rota /api/v1/usuarios registada
    2. lojas.ts: POST/PUT /api/v1/armazens agora admin-only, aceitam gestor_id (atribui/reatribui gestor numa transacção, o anterior volta a pendente); GET / agora traz o gestor de cada loja (join)

- Frontend: escolha-perfil.html e cadastro-loja.html removidos; registo-cliente.html simplificado (título genérico, redireciona para aguardando.html); index.html aponta "Criar conta" direto para lá
    1. main.js (login): redireciona para aguardando.html ou dashboard.html consoante o perfil

- Novo aguardando.html: ecrã de espera com botão "Verificar novamente" (chama /auth/me) e logout
    1. sidebar.js: bloqueia "pendente" fora do aguardando.html; corrigi um bug que introduzi a meio (parti a entrada "Produtos" sem querer, já reparado); adicionado item "Lojas" na sidebar, visível só para admin

- Novo lojas.html + lojas.js: página do admin para criar lojas e atribuir gestor via dropdown de pendentes, com modal reaproveitando o padrão do produtos.html
.text-muted adicionado ao style.css

⏳ Ainda falta resolver:

- Corrigir o link morto "Ver todos os armazéns →" no dashboard.html para apontar a /lojas.html

- Copiar todos os ficheiros alterados para /mnt/user-data/outputs e apresentar-tos
Um teste visual rápido / revisão geral antes de dizeres que está pronto
