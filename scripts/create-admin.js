const readline = require("readline/promises");
const { stdin, stdout } = require("process");
const bcrypt = require("bcrypt");
const db = require("../database");
const prompt = readline.createInterface({ input: stdin, output: stdout });

async function passwordPrompt() {
    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
        return prompt.question("Password (8 a 72 caracteres): ");
    }
    prompt.close();
    stdout.write("Password (8 a 72 caracteres): ");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    return new Promise((resolve, reject) => {
        let value = "";
        const finish = (error) => {
            stdin.removeListener("data", onData);
            stdin.setRawMode(false);
            stdin.pause();
            stdout.write("\n");
            error ? reject(error) : resolve(value);
        };
        const onData = (key) => {
            if (key === "\u0003") return finish(new Error("Operação cancelada."));
            if (key === "\r" || key === "\n") return finish();
            if (key === "\u007f" || key === "\b") value = value.slice(0, -1);
            else if (key >= " ") value += key;
        };
        stdin.on("data", onData);
    });
}

function run(sql, params = []) {
    return new Promise((resolve, reject) => db.run(sql, params, function (error) {
        if (error) reject(error);
        else resolve(this);
    }));
}

function get(sql, params = []) {
    return new Promise((resolve, reject) => db.get(sql, params, (error, row) => {
        if (error) reject(error);
        else resolve(row);
    }));
}

(async () => {
    try {
        const nome = (await prompt.question("Nome do administrador: ")).trim();
        const email = (await prompt.question("Email do administrador: ")).trim().toLowerCase();
        const telefone = (await prompt.question("Telefone: ")).trim();
        const password = await passwordPrompt();

        if (!nome || nome.length > 120 || !email || email.length > 254 || !telefone || telefone.length > 40 || password.length < 8 || password.length > 72) {
            throw new Error("Dados inválidos. Confirma os campos e os limites indicados.");
        }

        const existing = await get("SELECT id FROM utilizadores WHERE email = ?", [email]);
        const passwordHash = await bcrypt.hash(password, 10);

        if (existing) {
            await run("UPDATE utilizadores SET nome = ?, telefone = ?, password = ?, tipo = 'admin' WHERE id = ?", [nome, telefone, passwordHash, existing.id]);
            console.log(`A conta ${email} foi atualizada como administrador.`);
        } else {
            await run("INSERT INTO utilizadores (nome, email, telefone, password, tipo) VALUES (?, ?, ?, ?, 'admin')", [nome, email, telefone, passwordHash]);
            console.log(`Conta de administrador criada para ${email}.`);
        }
    } catch (error) {
        console.error("Não foi possível criar o administrador:", error.message);
        process.exitCode = 1;
    } finally {
        prompt.close();
        db.close();
    }
})();
