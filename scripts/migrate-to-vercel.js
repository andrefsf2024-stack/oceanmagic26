const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();
const { put } = require("@vercel/blob");
const db = require("../database");

if (!process.env.DATABASE_URL || !process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Define DATABASE_URL e BLOB_READ_WRITE_TOKEN em .env.local antes da migração.");
}

const source = new sqlite3.Database(path.join(__dirname, "..", "oceanmagic.db"), sqlite3.OPEN_READONLY);

function localAll(sql) {
    return new Promise((resolve, reject) => source.all(sql, (error, rows) => error ? reject(error) : resolve(rows)));
}

function remoteGet(sql, params = []) {
    return new Promise((resolve, reject) => db.get(sql, params, (error, row) => error ? reject(error) : resolve(row)));
}

function remoteRun(sql, params = []) {
    return new Promise((resolve, reject) => db.run(sql, params, function (error) {
        if (error) reject(error);
        else resolve(this);
    }));
}

(async () => {
    try {
        const existing = await remoteGet("SELECT (SELECT COUNT(*) FROM utilizadores) + (SELECT COUNT(*) FROM produtos) + (SELECT COUNT(*) FROM encomendas) AS total");
        if (Number(existing.total) > 0) throw new Error("A base de dados online já contém dados. A migração foi cancelada para evitar duplicados.");

        const users = await localAll("SELECT * FROM utilizadores ORDER BY id");
        const products = await localAll("SELECT * FROM produtos ORDER BY id");
        const orders = await localAll("SELECT * FROM encomendas ORDER BY id");
        const orderProducts = await localAll("SELECT * FROM encomenda_produtos ORDER BY id");

        for (const user of users) {
            await remoteRun("INSERT INTO utilizadores (id,nome,email,telefone,password,tipo,criado_em) VALUES (?,?,?,?,?,?,?)", [user.id,user.nome,user.email,user.telefone,user.password,user.tipo,user.criado_em]);
        }

        for (const product of products) {
            let image = product.imagem;
            if (image && image.startsWith("/imagens/")) {
                const imagePath = path.join(__dirname, "..", "public", image.replace(/^\/+/, ""));
                if (fs.existsSync(imagePath)) {
                    const extension = path.extname(imagePath).toLowerCase();
                    const contentType = ({ ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif" })[extension];
                    if (!contentType) throw new Error(`Formato de imagem não suportado: ${imagePath}`);
                    image = (await put(`produtos/migrado-${product.id}${extension}`, fs.readFileSync(imagePath), { access: "public", contentType })).url;
                } else {
                    image = null;
                }
            }
            await remoteRun("INSERT INTO produtos (id,nome,descricao,preco,categoria,stock,imagem,criado_em) VALUES (?,?,?,?,?,?,?,?)", [product.id,product.nome,product.descricao,product.preco,product.categoria,product.stock,image,product.criado_em]);
        }

        for (const order of orders) {
            await remoteRun("INSERT INTO encomendas (id,utilizador_id,morada,total,estado,criado_em) VALUES (?,?,?,?,?,?)", [order.id,order.utilizador_id,order.morada,order.total,order.estado,order.criado_em]);
        }

        for (const item of orderProducts) {
            await remoteRun("INSERT INTO encomenda_produtos (id,encomenda_id,produto_id,quantidade,preco) VALUES (?,?,?,?,?)", [item.id,item.encomenda_id,item.produto_id,item.quantidade,item.preco]);
        }

        for (const table of ["utilizadores", "produtos", "encomendas", "encomenda_produtos"]) {
            await remoteGet(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM ${table}`);
        }
        console.log(`Migração concluída: ${users.length} utilizadores, ${products.length} produtos, ${orders.length} encomendas.`);
    } catch (error) {
        console.error("Falha na migração:", error.message);
        process.exitCode = 1;
    } finally {
        source.close();
    }
})();
