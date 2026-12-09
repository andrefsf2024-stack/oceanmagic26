# Ocean Magic

Loja online em Express, com base de dados SQLite e páginas em português.

## Executar localmente

Requer Node.js 20.17 ou superior (dependência `sqlite3`).

```sh
npm install
npm start
```

Abre `http://localhost:3000`. As variáveis `DATABASE_PATH` e `UPLOAD_DIR` são opcionais em desenvolvimento; por omissão, a base de dados fica em `oceanmagic.db` e as imagens em `public/imagens`.

## Criar o administrador

Inicia o servidor uma vez para criar as tabelas e depois, noutra consola, executa:

```sh
npm run admin:create
```

O assistente pede nome, email, telefone e password (a password não aparece no terminal). Se o email já existir, a conta é promovida a administrador e a password é substituída. Usa isto apenas para a conta que controla a loja. O administrador inicia sessão em `/login.html` e é encaminhado para `/admin/`.

## Publicar na Vercel

A aplicação usa Express, Postgres gerido pela Neon e Vercel Blob para as fotografias. O ficheiro `server.js` exporta a aplicação para a Vercel; as páginas e imagens que já estão em `public/` são servidas como assets estáticos.

1. Envia este projeto para um repositório Git e importa-o na Vercel.
2. No Marketplace da Vercel, liga uma base de dados Neon Postgres e cria uma loja Vercel Blob para este projeto.
3. Confirma que a ligação Neon fornece `DATABASE_URL` e que o Blob fornece `BLOB_READ_WRITE_TOKEN` ao ambiente de produção.
4. Em **Settings → Environment Variables**, define `SESSION_SECRET` com um segredo aleatório longo e exclusivo. A aplicação recusa arrancar em produção sem esse segredo.
5. Publica o projeto. A Vercel pode usar `npm install` e `npm start`.

Para manter os dados locais que já existem, instala a CLI da Vercel e liga este diretório ao projeto, depois executa `vercel env pull .env.local` para obter as credenciais localmente. Antes de abrir a loja ao público, executa `npm run vercel:migrate` uma vez. O comando copia utilizadores, produtos, encomendas e imagens locais para a base de dados Neon e Blob. A migração só aceita uma base Neon vazia, para não criar duplicados.

Depois de ligar a conta Vercel e obter as variáveis com `vercel env pull .env.local`, executa `npm run admin:create` para criar a conta de administração na base online. Não publiques `.env.local` nem `.env` no Git.

Localmente, `npm start` continua a usar `oceanmagic.db` e `public/imagens` quando `DATABASE_URL` não está definida. Em produção, a aplicação exige `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN` e `SESSION_SECRET`.

O carrinho envia uma mensagem pré-preenchida de WhatsApp para **+351 968 912 026**. O checkout alternativo cria uma encomenda pendente e também abre o WhatsApp. Não há processamento automático de pagamentos com cartão/MB WAY; confirma as condições de pagamento manualmente antes de anunciar que a loja aceita pagamentos online.
