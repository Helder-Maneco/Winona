-- =============================
-- WINONA STOCK - BANCO DE DADOS
-- =============================

CREATE TYPE perfil_tipo AS ENUM ('admin', 'gestor', 'operador', 'cliente');

CREATE TABLE usuarios (
    id            SERIAL PRIMARY KEY,
    nome          VARCHAR(100) NOT NULL,
    email         VARCHAR(100) UNIQUE NOT NULL,
    senha         VARCHAR(255) NOT NULL,
    perfil        perfil_tipo NOT NULL,
    ativo         BOOLEAN DEFAULT true,
    criado_em     TIMESTAMP DEFAULT NOW(),
    atualizado_em TIMESTAMP DEFAULT NOW()
);

CREATE TABLE categorias (
    id        SERIAL PRIMARY KEY,
    nome      VARCHAR(100) UNIQUE NOT NULL,
    descricao TEXT,
    ativo     BOOLEAN DEFAULT true
);

CREATE TABLE armazens (
    id           SERIAL PRIMARY KEY,
    nome         VARCHAR(100) UNIQUE NOT NULL,
    localizacao  TEXT,
    ativo        BOOLEAN DEFAULT true
);

CREATE TABLE produtos (
    id               SERIAL PRIMARY KEY,
    ume              VARCHAR(50) UNIQUE NOT NULL,
    nome             VARCHAR(200) NOT NULL,
    categoria_id     INTEGER REFERENCES categorias(id),
    armazem_id       INTEGER REFERENCES armazens(id),
    fornecedor       VARCHAR(100),
    preco_compra     DECIMAL(10,2),
    preco_venda      DECIMAL(10,2),
    estoque_minimo   INTEGER DEFAULT 0,
    estoque_maximo   INTEGER DEFAULT 0,
    estoque_seguranca INTEGER DEFAULT 0, -- usado na fórmula de excesso/capital imobilizado (inteligencia.ts)
    estoque_ciclico   INTEGER DEFAULT 0, -- idem
    lead_time_dias   INTEGER DEFAULT 0,
    quantidade_atual INTEGER DEFAULT 0,
    possui_validade  BOOLEAN DEFAULT false,
    dias_validade    INTEGER,
    ativo            BOOLEAN DEFAULT true
);

CREATE TABLE movimentacoes (
    id                     SERIAL PRIMARY KEY,
    produto_id             INTEGER REFERENCES produtos(id),
    tipo                   VARCHAR(20) CHECK (tipo IN ('entrada', 'saida', 'ajuste')),
    quantidade_movimentada INTEGER NOT NULL,
    custo_unitario         DECIMAL(10,2),
    usuario_id             INTEGER REFERENCES usuarios(id),
    data                   TIMESTAMP DEFAULT NOW(),
    data_validade          DATE,
    observacao             TEXT
);

CREATE TABLE inventarios (
    id                  SERIAL PRIMARY KEY,
    data_inicio         TIMESTAMP DEFAULT NOW(),
    data_finalizacao    TIMESTAMP,
    status              VARCHAR(20) CHECK (status IN ('aberto', 'em_andamento', 'finalizado')),
    usuario_id          INTEGER REFERENCES usuarios(id),
    observacoes         TEXT,
    acuracia_percentual DECIMAL(5,2)
);

CREATE TABLE itens_inventario (
    id                  SERIAL PRIMARY KEY,
    inventario_id       INTEGER REFERENCES inventarios(id),
    produto_id          INTEGER REFERENCES produtos(id),
    quantidade_sistema  INTEGER NOT NULL,
    quantidade_fisica   INTEGER NOT NULL,
    divergencia         INTEGER GENERATED ALWAYS AS (quantidade_fisica - quantidade_sistema) STORED,
    usuario_contagem_id INTEGER REFERENCES usuarios(id),
    data_contagem       TIMESTAMP DEFAULT NOW()
);

-- =============================
-- ÍNDICES
-- =============================

CREATE INDEX idx_produtos_ume            ON produtos(ume);
CREATE INDEX idx_produtos_categoria      ON produtos(categoria_id);
CREATE INDEX idx_produtos_armazem        ON produtos(armazem_id);
CREATE INDEX idx_movimentacoes_produto   ON movimentacoes(produto_id);
CREATE INDEX idx_movimentacoes_data      ON movimentacoes(data);
CREATE INDEX idx_usuarios_email          ON usuarios(email);
CREATE INDEX idx_movimentacoes_validade  ON movimentacoes(data_validade)
    WHERE data_validade IS NOT NULL;
-- =============================
-- TRIGGER: atualizado_em auto
-- =============================

CREATE OR REPLACE FUNCTION fn_update_atualizado_em()
RETURNS TRIGGER AS $$
BEGIN
    NEW.atualizado_em = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_usuarios_atualizado_em
BEFORE UPDATE ON usuarios
FOR EACH ROW EXECUTE FUNCTION fn_update_atualizado_em();
