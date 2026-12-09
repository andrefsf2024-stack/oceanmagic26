const express = require("express");
const db = require("./database");
const multer = require("multer");
const path = require("path");
const cookieSession = require("cookie-session");
const bcrypt = require("bcrypt");
const fs = require("fs");
const os = require("os");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// ========================================
// UPLOAD DE IMAGENS
// ========================================

const pastaImagens = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "public", "imagens"));
const pastaUploads = process.env.VERCEL ? path.join(os.tmpdir(), "oceanmagic-uploads") : pastaImagens;

if (!fs.existsSync(pastaImagens)) {
    fs.mkdirSync(pastaImagens, {
        recursive: true
    });
}

if (!fs.existsSync(pastaUploads)) fs.mkdirSync(pastaUploads, { recursive: true });

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, pastaUploads);
    },

    filename: (req, file, cb) => {
        const extensao = path.extname(file.originalname).toLowerCase();

        const nome =
            Date.now() +
            "-" +
            Math.round(Math.random() * 100000) +
            extensao;

        cb(null, nome);
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: process.env.VERCEL ? 4 * 1024 * 1024 : 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        if (!new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]).has(file.mimetype)) {
            return cb(new Error("O ficheiro tem de ser uma imagem."));
        }
        cb(null, true);
    }
});

async function guardarImagemProduto(req, res, next) {
    if (!req.file || !process.env.VERCEL) {
        if (req.file) req.file.url = "/imagens/" + req.file.filename;
        return next();
    }
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
        fs.unlink(req.file.path, () => {});
        return res.status(503).json({ erro: "O armazenamento de imagens ainda não está configurado." });
    }
    try {
        const { put } = require("@vercel/blob");
        const blob = await put(`produtos/${req.file.filename}`, fs.createReadStream(req.file.path), {
            access: "public",
            contentType: req.file.mimetype
        });
        req.file.url = blob.url;
        next();
    } catch (error) {
        console.error("Erro ao guardar imagem no Vercel Blob:", error);
        fs.unlink(req.file.path, () => {});
        res.status(500).json({ erro: "Não foi possível guardar a imagem do produto." });
    }
}

function apagarImagemProduto(url) {
    if (typeof url !== "string") return;
    if (url.startsWith("https://") && new URL(url).hostname.endsWith(".blob.vercel-storage.com") && process.env.VERCEL) {
        require("@vercel/blob").del(url).catch(error => console.error("Erro ao apagar imagem do Blob:", error));
        return;
    }
    if (!url.startsWith("/imagens/")) return;
    const nome = path.basename(url);
    if (nome && nome !== "." && nome !== "..") fs.unlink(path.join(pastaImagens, nome), () => {});
}

function limparUploadProduto(file) {
    if (!file) return;
    if (file.url) apagarImagemProduto(file.url);
    if (file.path) fs.unlink(file.path, () => {});
}

// ========================================
// CONFIGURAÇÃO
// ========================================

if (process.env.NODE_ENV === "production" && !process.env.SESSION_SECRET) {
    throw new Error("Define SESSION_SECRET antes de iniciar em produção.");
}

if (process.env.VERCEL && !process.env.DATABASE_URL) {
    throw new Error("Liga uma base de dados Neon e define DATABASE_URL no projeto Vercel.");
}

if (process.env.TRUST_PROXY === "true" || process.env.VERCEL) app.set("trust proxy", 1);

app.use(express.json({ limit: "1mb" }));

app.use(
    express.urlencoded({
        extended: true
    })
);

app.use(cookieSession({
    name: "oceanmagic.session",
    keys: [process.env.SESSION_SECRET || "ocean-magic-segredo-apenas-desenvolvimento"],
    maxAge: 1000 * 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
}));

app.use(
    "/imagens",
    express.static(pastaImagens, { maxAge: "7d", fallthrough: true })
);

app.use(
    express.static(
        path.join(__dirname, "public")
    )
);

// ========================================
// TESTE
// ========================================

app.get("/teste", (req, res) => {
    res.send(
        "🌊 Ocean Magic está a funcionar!"
    );
});

// ========================================
// MIDDLEWARE ADMIN
// ========================================

function verificarAdmin(req, res, next) {

    if (!req.session.utilizador) {
        return res.status(401).json({
            erro: "Tens de iniciar sessão."
        });
    }

    if (
        req.session.utilizador.tipo !== "admin"
    ) {
        return res.status(403).json({
            erro: "Acesso reservado ao administrador."
        });
    }

    next();
}

// ========================================
// REGISTO
// ========================================

app.post("/registo", async (req, res) => {

    const {
        nome,
        email,
        telefone,
        password
    } = req.body;

    if (
        !nome ||
        !email ||
        !telefone ||
        !password
    ) {
        return res.status(400).json({
            erro: "Preenche todos os campos."
        });
    }

    if (typeof nome !== "string" || nome.trim().length > 120 || typeof email !== "string" || email.trim().length > 254 || typeof telefone !== "string" || telefone.trim().length > 40 || typeof password !== "string" || password.length < 8 || password.length > 72) {
        return res.status(400).json({ erro: "Verifica os campos. A password deve ter entre 8 e 72 caracteres." });
    }

    const emailNormalizado = email.trim().toLowerCase();

    try {

        db.get(
            `
            SELECT id
            FROM utilizadores
            WHERE email = ?
            `,
            [emailNormalizado],
            async (err, utilizador) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro: "Erro na base de dados."
                    });
                }

                if (utilizador) {
                    return res.status(400).json({
                        erro: "Este email já está registado."
                    });
                }

                const passwordHash =
                    await bcrypt.hash(
                        password,
                        10
                    );

                db.run(
                    `
                    INSERT INTO utilizadores
                    (
                        nome,
                        email,
                        telefone,
                        password,
                        tipo
                    )
                    VALUES (?, ?, ?, ?, ?)
                    `,
                    [
                        nome.trim(),
                        emailNormalizado,
                        telefone.trim(),
                        passwordHash,
                        "cliente"
                    ],
                    function (err) {

                        if (err) {
                            console.error(err);

                            return res.status(500).json({
                                erro: "Erro ao criar a conta."
                            });
                        }

                        req.session.utilizador = {
                            id: this.lastID,
                            nome: nome.trim(),
                            email: emailNormalizado,
                            telefone: telefone.trim(),
                            tipo: "cliente"
                        };

                        res.json({
                            mensagem:
                                "Conta criada com sucesso!"
                        });
                    }
                );
            }
        );

    } catch (erro) {

        console.error(erro);

        res.status(500).json({
            erro: "Erro ao criar a conta."
        });
    }
});

// ========================================
// LOGIN
// ========================================

app.post("/login", (req, res) => {

    const {
        email,
        password
    } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            erro:
                "Preenche o email e a password."
        });
    }

    db.get(
        `
        SELECT *
        FROM utilizadores
        WHERE email = ?
        `,
        [typeof email === "string" ? email.trim().toLowerCase() : ""],
        async (err, utilizador) => {

            if (err) {
                console.error(err);

                return res.status(500).json({
                    erro: "Erro na base de dados."
                });
            }

            if (!utilizador) {
                return res.status(401).json({
                    erro:
                        "Email ou password incorretos."
                });
            }

            try {

                const passwordCorreta =
                    await bcrypt.compare(
                        password,
                        utilizador.password
                    );

                if (!passwordCorreta) {
                    return res.status(401).json({
                        erro:
                            "Email ou password incorretos."
                    });
                }

                req.session.utilizador = {
                    id: utilizador.id,
                    nome: utilizador.nome,
                    email: utilizador.email,
                    telefone: utilizador.telefone,
                    tipo: utilizador.tipo
                };

                res.json({
                    mensagem:
                        "Login efetuado com sucesso!",
                    tipo:
                        utilizador.tipo
                });

            } catch (erro) {

                console.error(erro);

                res.status(500).json({
                    erro:
                        "Erro ao iniciar sessão."
                });
            }
        }
    );
});

// ========================================
// UTILIZADOR ATUAL
// ========================================

app.get(
    "/utilizador-atual",
    (req, res) => {

        if (!req.session.utilizador) {
            return res.json({
                autenticado: false
            });
        }

        res.json({
            autenticado: true,
            utilizador:
                req.session.utilizador
        });
    }
);

// ========================================
// LOGOUT
// ========================================

app.post(
    "/logout",
    (req, res) => {

        req.session = null;
        res.json({ mensagem: "Sessão terminada com sucesso." });
    }
);

// ========================================
// PRODUTOS PÚBLICOS
// APENAS STOCK > 0
// ========================================

app.get(
    "/produtos",
    (req, res) => {

        db.all(
            `
            SELECT *
            FROM produtos
            WHERE stock > 0
            ORDER BY id DESC
            `,
            [],
            (err, produtos) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao carregar produtos."
                    });
                }

                res.json(produtos);
            }
        );
    }
);

// ========================================
// PRODUTO INDIVIDUAL
// ========================================

app.get(
    "/produto/:id",
    (req, res) => {

        const id = req.params.id;

        db.get(
            `
            SELECT *
            FROM produtos
            WHERE id = ?
            AND stock > 0
            `,
            [id],
            (err, produto) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao carregar produto."
                    });
                }

                if (!produto) {
                    return res.status(404).json({
                        erro:
                            "Produto não encontrado."
                    });
                }

                res.json(produto);
            }
        );
    }
);

// ========================================
// ADMIN
// VER TODOS OS PRODUTOS
// INCLUI STOCK 0
// ========================================

app.get(
    "/admin/produtos",
    verificarAdmin,
    (req, res) => {

        db.all(
            `
            SELECT *
            FROM produtos
            ORDER BY id DESC
            `,
            [],
            (err, produtos) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao carregar produtos."
                    });
                }

                res.json(produtos);
            }
        );
    }
);

// ========================================
// ADMIN
// ESTATÍSTICAS
// ========================================

app.get(
    "/admin/estatisticas",
    verificarAdmin,
    (req, res) => {

        db.get(
            `
            SELECT COUNT(*) AS total
            FROM produtos
            `,
            [],
            (err, produtos) => {

                if (err) {
                    return res.status(500).json({
                        erro:
                            "Erro ao carregar estatísticas."
                    });
                }

                db.get(
                    `
                    SELECT COUNT(*) AS total
                    FROM produtos
                    WHERE stock > 0
                    `,
                    [],
                    (err, disponiveis) => {

                        if (err) {
                            return res.status(500).json({
                                erro:
                                    "Erro ao carregar estatísticas."
                            });
                        }

                        db.get(
                            `
                            SELECT COUNT(*) AS total
                            FROM produtos
                            WHERE stock = 0
                            `,
                            [],
                            (err, semStock) => {

                                if (err) {
                                    return res.status(500).json({
                                        erro:
                                            "Erro ao carregar estatísticas."
                                    });
                                }

                                db.get(
                                    `
                                    SELECT
                                        COALESCE(
                                            SUM(stock),
                                            0
                                        ) AS total
                                    FROM produtos
                                    `,
                                    [],
                                    (err, stock) => {

                                        if (err) {
                                            return res.status(500).json({
                                                erro:
                                                    "Erro ao carregar estatísticas."
                                            });
                                        }

                                        res.json({
                                            produtos:
                                                produtos.total,
                                            disponiveis:
                                                disponiveis.total,
                                            semStock:
                                                semStock.total,
                                            stock:
                                                stock.total
                                        });
                                    }
                                );
                            }
                        );
                    }
                );
            }
        );
    }
);

// ========================================
// ADMIN
// ADICIONAR PRODUTO
// ========================================

app.post(
    "/admin/produtos",
    verificarAdmin,
    upload.single("imagem"),
    guardarImagemProduto,
    (req, res) => {

        const {
            nome,
            descricao,
            preco,
            categoria,
            stock
        } = req.body;

        if (
            !nome ||
            preco === undefined ||
            stock === undefined
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Preenche os campos obrigatórios."
            });
        }

        const precoNumero =
            Number(preco);

        const stockNumero =
            Number(stock);

        if (
            !Number.isFinite(precoNumero) ||
            precoNumero < 0
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Preço inválido."
            });
        }

        if (
            !Number.isInteger(stockNumero) ||
            stockNumero < 0
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Stock inválido."
            });
        }

        const imagem = req.file ? req.file.url : null;

        db.run(
            `
            INSERT INTO produtos
            (
                nome,
                descricao,
                preco,
                categoria,
                stock,
                imagem
            )
            VALUES (?, ?, ?, ?, ?, ?)
            `,
            [
                nome,
                descricao || "",
                precoNumero,
                categoria || "Outros",
                stockNumero,
                imagem
            ],
            function (err) {

                if (err) {
                    console.error(err);

                    if (req.file) {
                        limparUploadProduto(req.file);
                    }

                    return res.status(500).json({
                        erro:
                            "Erro ao adicionar o produto."
                    });
                }

                res.json({
                    mensagem:
                        "Produto adicionado com sucesso!",
                    id:
                        this.lastID,
                    imagem:
                        imagem
                });
            }
        );
    }
);

// ========================================
// ADMIN
// EDITAR PRODUTO
// ========================================

app.put(
    "/admin/produtos/:id",
    verificarAdmin,
    upload.single("imagem"),
    guardarImagemProduto,
    (req, res) => {

        const id = req.params.id;

        const {
            nome,
            descricao,
            preco,
            categoria,
            stock
        } = req.body;

        if (
            !nome ||
            preco === undefined ||
            stock === undefined
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Preenche os campos obrigatórios."
            });
        }

        const precoNumero =
            Number(preco);

        const stockNumero =
            Number(stock);

        if (
            !Number.isFinite(precoNumero) ||
            precoNumero < 0
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Preço inválido."
            });
        }

        if (
            !Number.isInteger(stockNumero) ||
            stockNumero < 0
        ) {

            if (req.file) {
                limparUploadProduto(req.file);
            }

            return res.status(400).json({
                erro:
                    "Stock inválido."
            });
        }

        db.get(
            `
            SELECT *
            FROM produtos
            WHERE id = ?
            `,
            [id],
            (err, produto) => {

                if (err) {
                    console.error(err);

                    if (req.file) {
                        limparUploadProduto(req.file);
                    }

                    return res.status(500).json({
                        erro:
                            "Erro ao procurar o produto."
                    });
                }

                if (!produto) {

                    if (req.file) {
                        limparUploadProduto(req.file);
                    }

                    return res.status(404).json({
                        erro:
                            "Produto não encontrado."
                    });
                }

                let imagem =
                    produto.imagem;

                if (req.file) {
                    imagem = req.file.url;
                }

                db.run(
                    `
                    UPDATE produtos
                    SET
                        nome = ?,
                        descricao = ?,
                        preco = ?,
                        categoria = ?,
                        stock = ?,
                        imagem = ?
                    WHERE id = ?
                    `,
                    [
                        nome,
                        descricao || "",
                        precoNumero,
                        categoria || "Outros",
                        stockNumero,
                        imagem,
                        id
                    ],
                    function (err) {

                        if (err) {
                            console.error(err);

                            if (req.file) {
                                limparUploadProduto(req.file);
                            }

                            return res.status(500).json({
                                erro:
                                    "Erro ao editar o produto."
                            });
                        }

                        // Apagar imagem antiga
                        if (
                            req.file &&
                            produto.imagem
                        ) {

                            apagarImagemProduto(produto.imagem);
                        }

                        res.json({
                            mensagem:
                                "Produto atualizado com sucesso!"
                        });
                    }
                );
            }
        );
    }
);

// ========================================
// ADMIN
// APAGAR PRODUTO
// ========================================

app.delete(
    "/admin/produtos/:id",
    verificarAdmin,
    (req, res) => {

        const id = req.params.id;

        db.get(
            `
            SELECT *
            FROM produtos
            WHERE id = ?
            `,
            [id],
            (err, produto) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao procurar o produto."
                    });
                }

                if (!produto) {
                    return res.status(404).json({
                        erro:
                            "Produto não encontrado."
                    });
                }

                db.run(
                    `
                    DELETE FROM produtos
                    WHERE id = ?
                    `,
                    [id],
                    function (err) {

                        if (err) {
                            console.error(err);

                            return res.status(500).json({
                                erro:
                                    "Não foi possível apagar o produto."
                            });
                        }

                        if (produto.imagem) {

                            apagarImagemProduto(produto.imagem);
                        }

                        res.json({
                            mensagem:
                                "Produto apagado com sucesso!"
                        });
                    }
                );
            }
        );
    }
);

// ========================================
// ADMIN
// VER ENCOMENDAS
// ========================================

app.get(
    "/admin/encomendas",
    verificarAdmin,
    (req, res) => {

        db.all(
            `
            SELECT
                encomendas.*,
                utilizadores.nome,
                utilizadores.email,
                utilizadores.telefone
            FROM encomendas
            INNER JOIN utilizadores
            ON utilizadores.id =
               encomendas.utilizador_id
            ORDER BY
                encomendas.id DESC
            `,
            [],
            (err, encomendas) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao carregar encomendas."
                    });
                }

                res.json(encomendas);
            }
        );
    }
);

// ========================================
// CRIAR ENCOMENDA
// ========================================

app.post(
    "/encomendas",
    (req, res) => {

        console.log(
            "📦 Pedido recebido:",
            req.body
        );

        if (!req.session.utilizador) {
            return res.status(401).json({
                erro:
                    "Tens de iniciar sessão para comprar."
            });
        }

        const utilizadorId =
            req.session.utilizador.id;

        const {
            morada,
            pagamento,
            produtos
        } = req.body;

        if (!morada) {
            return res.status(400).json({
                erro:
                    "A morada é obrigatória."
            });
        }

        if (typeof morada !== "string" || morada.trim().length > 500) {
            return res.status(400).json({ erro: "A morada é inválida." });
        }

        if (!pagamento) {
            return res.status(400).json({
                erro:
                    "Escolhe um método de pagamento."
            });
        }

        if (!new Set(["MB WAY", "Transferência bancária", "À cobrança"]).has(pagamento)) {
            return res.status(400).json({ erro: "Método de pagamento inválido." });
        }

        if (
            !Array.isArray(produtos) ||
            produtos.length === 0
        ) {
            return res.status(400).json({
                erro:
                    "O carrinho está vazio."
            });
        }

        const ids =
            produtos.map(
                produto =>
                    Number(produto.id)
            );

        if (ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
            return res.status(400).json({
                erro:
                    "O carrinho contém produtos inválidos ou repetidos."
            });
        }

        const placeholders =
            ids.map(() => "?").join(",");

        db.all(
            `
            SELECT *
            FROM produtos
            WHERE id IN (${placeholders})
            `,
            ids,
            (err, produtosBD) => {

                if (err) {
                    console.error(err);

                    return res.status(500).json({
                        erro:
                            "Erro ao verificar os produtos."
                    });
                }

                if (
                    produtosBD.length !==
                    produtos.length
                ) {
                    return res.status(400).json({
                        erro:
                            "Um ou mais produtos já não estão disponíveis."
                    });
                }

                let total = 0;
                const itens = [];

                for (
                    const produtoCarrinho
                    of produtos
                ) {

                    const produtoBD =
                        produtosBD.find(
                            produto =>
                                Number(produto.id) ===
                                Number(
                                    produtoCarrinho.id
                                )
                        );

                    if (!produtoBD) {
                        return res.status(400).json({
                            erro:
                                "Produto não encontrado."
                        });
                    }

                    const quantidade = Number(produtoCarrinho.quantidade);

                    if (
                        !Number.isInteger(
                            quantidade
                        ) ||
                        quantidade <= 0
                    ) {
                        return res.status(400).json({
                            erro:
                                "Quantidade inválida."
                        });
                    }

                    if (
                        quantidade >
                        produtoBD.stock
                    ) {
                        return res.status(400).json({
                            erro:
                                `Stock insuficiente para ${produtoBD.nome}.`
                        });
                    }

                    total +=
                        Number(
                            produtoBD.preco
                        ) * quantidade;

                    itens.push({
                        produtoId:
                            Number(produtoBD.id),
                        quantidade:
                            quantidade,
                        preco:
                            produtoBD.preco
                    });
                }

                db.run(
                    `
                    INSERT INTO encomendas
                    (
                        utilizador_id,
                        morada,
                        total
                    )
                    VALUES (?, ?, ?)
                    `,
                    [
                        utilizadorId,
                        morada,
                        total
                    ],
                    function (err) {

                        if (err) {
                            console.error(err);

                            return res.status(500).json({
                                erro:
                                    "Erro ao criar a encomenda."
                            });
                        }

                        const encomendaId =
                            this.lastID;

                        let concluidos = 0;

                        itens.forEach(item => {

                            db.run(
                                `
                                INSERT INTO encomenda_produtos
                                (
                                    encomenda_id,
                                    produto_id,
                                    quantidade,
                                    preco
                                )
                                VALUES (?, ?, ?, ?)
                                `,
                                [
                                    encomendaId,
                                    item.produtoId,
                                    item.quantidade,
                                    item.preco
                                ],
                                (err) => {

                                    if (err) {
                                        console.error(err);

                                        return res.status(500).json({
                                            erro:
                                                "Erro ao guardar os produtos."
                                        });
                                    }

                                    db.run(
                                        `
                                        UPDATE produtos
                                        SET stock =
                                            stock - ?
                                        WHERE id = ?
                                        AND stock >= ?
                                        `,
                                        [
                                            item.quantidade,
                                            item.produtoId,
                                            item.quantidade
                                        ],
                                        function (err) {

                                            if (err) {
                                                console.error(err);

                                                return res.status(500).json({
                                                    erro:
                                                        "Erro ao atualizar o stock."
                                                });
                                            }

                                            if (
                                                this.changes === 0
                                            ) {
                                                return res.status(400).json({
                                                    erro:
                                                        "O stock foi alterado. Tenta novamente."
                                                });
                                            }

                                            concluidos++;

                                            if (
                                                concluidos ===
                                                itens.length
                                            ) {

                                                res.json({
                                                    mensagem:
                                                        "Encomenda criada com sucesso!",
                                                    encomendaId:
                                                        encomendaId,
                                                    total:
                                                        total
                                                });
                                            }
                                        }
                                    );
                                }
                            );
                        });
                    }
                );
            }
        );
    }
);

// ========================================
// INICIAR SERVIDOR
// ========================================

if (!process.env.VERCEL) {
    app.listen(PORT, () => {
        console.log(`🌊 Ocean Magic: http://localhost:${PORT}`);
    });
}

module.exports = app;
