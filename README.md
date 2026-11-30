# Estokê

Controle de estoque e notas fiscais, dividido em dois projetos no mesmo
repositório: uma API REST em Node e um aplicativo mobile em React Native.

```
Estoke/
├── estoke-api/      API REST (Node + Express + PostgreSQL)
│   └── docs/        documentos de planejamento do projeto (PDF)
└── estoke-mobile/   App mobile (React Native + Expo)
```

---

## Tecnologias

### Backend (`estoke-api`)

| Tecnologia | Papel no projeto |
|---|---|
| **TypeScript 7** | Tipagem em todo o código. Config estrita: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` |
| **Node + ESM** | `"type": "module"`, imports com extensão `.js` |
| **Express 5** | Servidor HTTP e roteamento |
| **PostgreSQL** via **`pg`** | Banco de dados. **SQL escrito à mão**, sem ORM |
| **Docker + Compose** | Sobem o PostgreSQL localmente (e, por perfil, a própria API e o Adminer). O banco não depende mais de serviço gerenciado |
| **unpdf** | Extrai o texto do PDF da nota fiscal (pdf.js por baixo), sem binário externo |
| **multer** | Recebe o upload do PDF em memória — nada é gravado em disco |
| **AWS SDK (S3)** | Fala com o **Cloudflare R2**, que guarda o PDF original das notas. API S3, então troca de provedor é só mudar o endpoint |
| **Zod 4** | Valida a entrada e **gera os DTOs** com `z.infer` — não há classes de entidade |
| **tsyringe** | Injeção de dependência (`@injectable` / `@inject`) ligando casos de uso aos repositórios |
| **jsonwebtoken** | Emissão e validação do token JWT |
| **bcryptjs** | Hash da senha (custo 10) |
| **cors** | Libera o navegador a chamar a API (necessário para `npm run web` do app) |
| **dotenv** | Carrega o `.env` |
| **tsx** | Roda TypeScript direto em desenvolvimento (`pnpm dev`) |
| **pnpm** | Gerenciador de pacotes |

### Mobile (`estoke-mobile`)

| Tecnologia | Papel no projeto |
|---|---|
| **React Native 0.86** + **React 19** | Base do app |
| **Expo SDK 57** | Build, execução e acesso a APIs nativas |
| **expo-router 57** | Navegação por arquivos (abas + modais) |
| **expo-secure-store** | Guarda o token JWT com segurança no aparelho |
| **TypeScript** | Tipagem, incluindo os tipos de resposta da API |
| **@expo/vector-icons** | Ícones (Ionicons e MaterialCommunityIcons) |
| **react-native-web** | Permite rodar no navegador durante o desenvolvimento |

Sem biblioteca de estado global, sem cliente HTTP externo e sem UI kit — o app
usa `fetch`, Context API e `StyleSheet` nativo.

---

## Backend

### Arquitetura

Um módulo por domínio, sempre com os mesmos seis arquivos. Criar um módulo novo
é repetir o formato e registrar o repositório no container.

```
src/modules/<modulo>/
├── applications/
│   ├── schemas/        Zod valida a entrada e gera o DTO (z.infer)
│   └── useCases/       uma classe por operação, @injectable
├── domain/
│   ├── repositories/   só a interface I<X>Repository
│   └── services/       interface de serviço, quando o módulo tem um
└── infra/
    ├── http/
    │   ├── controller/ Schema.parse() → container.resolve() → res.json()
    │   └── routes/     index.routes.ts (descoberto automaticamente)
    ├── postgre/        SQL cru com pg.Pool
    ├── pdf/            leitura do DANFE (só em notaFiscal)
    └── storage/        PDF no bucket R2 (só em notaFiscal)
```

```
src/shared/
├── app.ts              monta o Express, varre src/ atrás de index.routes.ts
├── server.ts           ponto de entrada
├── config/
│   ├── auth.ts         segredo do JWT, expiração e custo do bcrypt
│   ├── empresa.ts      CNPJ da empresa (decide entrada/saída na análise)
│   └── armazenamento.ts  bucket do R2 (opcional: em branco, desliga o recurso)
├── fiscal/             CNPJ, chave de acesso, número e data no padrão BR
├── auth/token.ts       assina e valida o JWT
├── middlewares/        autenticação (obrigatória e opcional)
├── container/          registro das dependências do tsyringe
├── postgre/
│   ├── connection.ts   pool do PostgreSQL
│   └── log.ts          grava o log de alterações (compartilhado)
└── types/express.d.ts  adiciona req.usuario ao Request do Express
```

### Infraestrutura

```
estoke-api/
├── docker-compose.yml          db (sempre) + api, adminer e s3 (por perfil)
├── Dockerfile                  imagem da API (build multi-stage com pnpm)
├── .dockerignore
├── scripts/demo-r2.ts          demonstração do bucket, fora da API
└── docker/postgres/
    ├── init/01-schema.sql      DDL completo, aplicado na primeira subida do banco
    └── migrations/             alterações para banco que já existe
```

O PostgreSQL roda em container (`postgres:17-alpine`) com os dados num volume
nomeado (`estoke-pgdata`), então parar os containers não apaga nada — só
`docker compose down -v` zera o banco.

O `01-schema.sql` **só roda na primeira subida do volume**. Banco que já existe
recebe as mudanças pelos arquivos de `docker/postgres/migrations/`, que são
idempotentes e podem ser reaplicados sem medo.

### Caminho de uma requisição

```
rota → middleware de autenticação → controller → use case → repository → SQL
```

O `app.ts` percorre `src/` procurando arquivos `index.routes.ts` e registra cada
um automaticamente — não existe lista central de rotas. No fim da cadeia há um
tratador de erros: falha de validação do Zod vira **400** com a lista de campos;
o resto vira **500** em JSON, sem expor stack trace.

### Autenticação

Login por **e-mail e senha**. A senha nunca é guardada em texto puro — vai para
o banco como hash bcrypt, e nenhuma consulta devolve a coluna `SENHA` a não ser
a conferência do login.

O login devolve um JWT cujo `subject` é o id do usuário. O app manda esse token
em `Authorization: Bearer <token>` e o middleware resolve o usuário a partir
dele. Todas as rotas de estoque e de notas são protegidas; sem token válido a
resposta é **401**.

E-mail inexistente e senha errada devolvem **a mesma** mensagem e o mesmo
status, para não revelar quais e-mails existem.

### Log de movimentações

Toda escrita é registrada **coluna a coluna** na tabela de log do módulo, dentro
da mesma transação da operação (`BEGIN` / `COMMIT` / `ROLLBACK`):

| Operação | O que vai para o log |
|---|---|
| Criação | uma linha por coluna, com `VALOR_ANTERIOR` nulo |
| Edição | só as colunas que realmente mudaram |
| Exclusão | uma linha marcando `EXCLUIDO_EM` |

O valor gravado é o que o **banco** armazenou (vindo de `RETURNING`), não o que
chegou na requisição — então um valor arredondado por `NUMERIC(14,2)` aparece no
log já arredondado. Como a transação é única, um erro desfaz a operação e o log
junto, sem deixar registro órfão.

A exclusão é **lógica**: preenche `EXCLUIDO_EM` e some das listagens, mas o
histórico continua no banco.

### Endpoints

| Método | Rota | Protegida | O que faz |
|---|---|---|---|
| `POST` | `/usuarios/` | não* | Cadastra usuário |
| `POST` | `/usuarios/login` | não | Devolve o token |
| `GET` | `/usuarios/perfil` | sim | Dados do usuário do token |
| `GET` | `/estoque/` | sim | Lista produtos ativos |
| `POST` | `/estoque/` | sim | Entrada de produto |
| `PUT` | `/estoque/:idProduto` | sim | Edição parcial |
| `DELETE` | `/estoque/:idProduto` | sim | Exclusão lógica |
| `GET` | `/estoque/:idProduto/log` | sim | Histórico do produto |
| `POST` | `/notas-fiscais/analisar` | sim | **Lê um DANFE em PDF e devolve os campos** (não cadastra) |
| `GET` | `/notas-fiscais/` | sim | Lista notas (`?tipo=ENTRADA\|SAIDA`) |
| `POST` | `/notas-fiscais/` | sim | Cadastra nota |
| `PUT` | `/notas-fiscais/:idNotaFiscal` | sim | Edição parcial |
| `DELETE` | `/notas-fiscais/:idNotaFiscal` | sim | Exclusão lógica |
| `GET` | `/notas-fiscais/:idNotaFiscal/log` | sim | Histórico da nota |
| `GET` | `/notas-fiscais/:idNotaFiscal/arquivo` | sim | **Link temporário para o PDF original** da nota |

\* O cadastro é público para permitir criar o primeiro usuário. Se vier um token
válido, o `CRIADO_POR` é preenchido com quem cadastrou.

#### Erros

O que o usuário pode corrigir volta com o status certo e a mensagem em
`message`, pronta para ir à tela: **400** para dado inválido (as falhas de
validação vêm detalhadas em `erros`), **409** para a nota que já foi
cadastrada — mesmo número, série e CNPJ, que é o que o índice
`UQ_NOTA_FISCAL_ATIVA` garante. Só o que ninguém previu vira **500** com
"Erro interno no servidor", sem detalhe, e aparece inteiro no log do
servidor.

### Análise automática de nota fiscal

`POST /notas-fiscais/analisar` recebe o **DANFE em PDF** e devolve os campos
lidos. **Não cadastra nada**: a análise é para pré-preencher o formulário, e
quem confere e confirma é o usuário.

```bash
curl -X POST http://localhost:8085/notas-fiscais/analisar \
  -H "Authorization: Bearer <token>" \
  -F "arquivo=@nota.pdf"
```

A resposta tem três partes:

| Campo | O que traz |
|---|---|
| `nota` | tudo que foi lido — chave, emitente, destinatário, itens, valores. O que não foi encontrado vem `null` |
| `sugestao` | os campos prontos para o `POST /notas-fiscais/`, ou `null` se faltou algum obrigatório |
| `anexo` | o PDF já guardado no bucket (`chave`, `nome`, `tamanho`), ou `null` se o armazenamento está desligado |
| `avisos` | o que não bateu: soma dos itens, dígito verificador, empresa não identificada |

```json
{
  "arquivo": "nota.pdf",
  "nota": {
    "chaveAcesso": "41261111222333000181550010000123451800423174",
    "numero": "12345",
    "serie": "1",
    "dataEmissao": "2026-11-18",
    "emitente":     { "cnpj": "11222333000181", "razaoSocial": "PEDAL FORTE DISTRIBUIDORA DE PECAS LTDA" },
    "destinatario": { "cnpj": "44555666000181", "razaoSocial": "ESTOKE COMERCIO DE PECAS E ACESSORIOS LTDA" },
    "tipo": "ENTRADA",
    "valorTotalNota": 13778.6,
    "itens": [
      { "codigo": "7891001", "descricao": "PNEU MTB 29X2.10 BORRACHA PRETA KEVLAR",
        "ncm": "40115000", "cfop": "5102", "unidade": "UN",
        "quantidade": 24, "valorUnitario": 189.9, "valorTotal": 4557.6 }
    ]
  },
  "sugestao": { "numero": "12345", "serie": "1", "tipo": "ENTRADA", "...": "..." },
  "avisos": []
}
```

#### Como o tipo é decidido

No DANFE o indicador `0 - ENTRADA / 1 - SAÍDA` é do **emitente** — uma nota de
compra chega marcada como *saída*, porque é saída do fornecedor. Ler esse campo
direto daria o tipo invertido.

Quem decide é o CNPJ configurado em `EMPRESA_CNPJ`:

| Onde está o CNPJ da empresa | Tipo |
|---|---|
| Destinatário | `ENTRADA` |
| Emitente | `SAIDA` |
| Em nenhum dos dois | `null` + aviso |

Sem `EMPRESA_CNPJ` definido a API continua funcionando — só devolve `tipo: null`
e avisa que falta configurar.

#### De onde vem cada campo

A fonte mais confiável é a **chave de acesso**, que carrega em posição fixa o
CNPJ do emitente, a série, o número e a competência (`cUF AAMM CNPJ mod série
nNF tpEmis cNF DV`). Isso não depende do layout de cada emissor. O texto
impresso entra como complemento e como alternativa quando a chave não é lida.

Os itens saem da tabela de produtos, ancorados em NCM (8 dígitos), CST, CFOP e
unidade — as colunas que todo DANFE tem na mesma ordem.

#### Conferências feitas

- dígito verificador da chave de acesso e dos dois CNPJs;
- soma dos itens contra o valor total dos produtos;
- produtos + frete contra o total da nota;
- CFOP fora do padrão;
- nenhum item reconhecido.

Cada divergência vira um aviso com o campo e a explicação — a análise **nunca
inventa valor**: o que não foi lido fica `null`.

#### Limites

Só funciona em PDF com **texto extraível**, que é o caso do DANFE emitido por
sistema. Nota digitalizada (foto ou scan) é imagem e precisaria de OCR, que não
está implementado — nesse caso a resposta vem com tudo `null` e o aviso de que
nenhum item foi reconhecido.

Quando o arquivo não dá para abrir — PDF corrompido, protegido por senha ou
que na verdade é outra coisa — a resposta é **400** com a explicação, e não
um erro genérico: quem está na tela precisa saber o que fazer. O mesmo vale
para arquivo acima de 10 MB. Erro inesperado continua virando 500 sem
detalhe, para não vazar o que acontece por dentro.

Há duas notas de exemplo, uma de entrada e uma de saída, em
[`estoke-api/samples/notas-fiscais/`](estoke-api/samples/notas-fiscais/).

### PDF original guardado no bucket

O DANFE não é descartado depois de lido: ele vai para um **bucket no Cloudflare
R2** e a nota guarda só a chave do objeto. O banco fica leve (uma linha de texto
em vez de um arquivo de alguns MB) e o documento original continua disponível
para auditoria ou divergência com fornecedor.

O R2 é **S3-compatível**, então quem conversa com ele é o SDK da AWS. Trocar por
S3, MinIO ou outro compatível é mudar o endpoint, nada mais.

#### O caminho do arquivo

```
POST /notas-fiscais/analisar
   → lê os campos do PDF
   → sobe o arquivo como  pendentes/<uuid>.pdf
   → devolve a chave em "anexo"

POST /notas-fiscais/  (com "arquivoChave")
   → copia para  notas/<ano>/<mês>/<cnpj>-<número>-<série>.pdf
   → apaga o pendente
   → grava a chave na coluna ARQUIVO_CHAVE

GET /notas-fiscais/:id/arquivo
   → devolve uma URL assinada de 5 minutos
```

O arquivo sobe **antes** de a nota existir, porque é na análise que ele chega.
Quem desiste do formulário deixa um objeto em `pendentes/` — lixo previsto, que
uma **regra de ciclo de vida do bucket** deve apagar depois de 1 dia. Essa regra
é configurada no painel do R2, não pelo código.

#### Segurança

O bucket é **privado**: ninguém abre o PDF pela URL direta. O download sai sempre
por URL assinada de vida curta, e a credencial do bucket nunca chega ao
aplicativo. O `arquivoChave` que o cliente envia é validado contra o formato
`pendentes/<uuid>.pdf`, então não dá para apontar o cadastro de uma nota para um
objeto qualquer do bucket.

#### Quando não está configurado

Deixando as variáveis `R2_*` em branco, **a API sobe normalmente**: a análise do
DANFE continua funcionando e só o armazenamento fica desligado — mesma ideia do
`EMPRESA_CNPJ`. Preencher pela metade, aí sim, é erro e a API não sobe. Se o
envio falhar durante a análise, a resposta vem com os campos lidos e um aviso em
`avisos`, porque o que o usuário veio buscar são os dados da nota.

| Variável | Para quê |
|---|---|
| `R2_ACCOUNT_ID` | conta da Cloudflare — monta o endpoint do R2 |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | token com escopo *Object Read & Write* **só nesse bucket** |
| `R2_BUCKET` | nome do bucket |
| `R2_ENDPOINT` | aponta para outro S3 compatível em vez do R2 (desenvolvimento) |
| `R2_LINK_EXPIRA_EM` | validade do link em segundos (padrão 300) |

#### Em desenvolvimento, sem conta na Cloudflare

O perfil `demo` do compose sobe um **S3 Ninja**, que fala a mesma API S3 e serve
de dublê local:

```bash
pnpm demo:up     # sobe o dublê: API em :9000/s3, navegador em :9000/ui
pnpm demo:r2     # demonstração: sobe um PDF, assina o link e baixa de volta
pnpm demo:down
```

Para a API usar esse dublê, basta `R2_ENDPOINT=http://localhost:9000/s3` com as
credenciais que o próprio S3 Ninja mostra na tela inicial.

---

## Mobile

### Estrutura

```
app/                    rotas (expo-router: o arquivo é a rota)
├── _layout.tsx         provider de autenticação; sem token manda para /login
├── login.tsx           entrar e criar conta na mesma tela
├── (tabs)/
│   ├── _layout.tsx     barra de abas
│   ├── index.tsx       Início — o painel
│   ├── estoque.tsx     lista de produtos com busca
│   ├── notas.tsx       lista de notas com filtro por tipo
│   └── mais.tsx        perfil e sair
├── produto.tsx         formulário de produto (modal), novo e edição
└── nota.tsx            formulário de nota fiscal (modal), com leitura do PDF

src/
├── api.ts              chamadas HTTP e tipos das respostas (inclui o upload do PDF)
├── escolherPdf.ts      escolhe o PDF e o prepara para o upload
├── analiseNota.ts      traduz a análise nos campos do formulário
├── auth.tsx            contexto de autenticação
├── storage.ts          token no SecureStore (localStorage no navegador)
├── useDados.ts         carrega estoque + notas e deriva os números do início
├── theme.ts            cores, espaçamentos e o limite de estoque baixo
├── format.ts           moeda, datas, saudação e iniciais
└── components/ui.tsx   Cartao, Secao, Botao, Campo, Topo, Etiqueta, Vazio
```

### Navegação

Quatro abas — **Início**, **Estoque**, **Notas** e **Mais** — e os dois
formulários abrem como modal. O `_layout.tsx` raiz observa o estado de
autenticação: sem perfil carregado, qualquer rota redireciona para o login.

Ao focar uma tela, os dados são recarregados (`useFocusEffect`), então o painel
já reflete o que acabou de ser cadastrado. Puxar para baixo também atualiza.

### De onde vêm os números do painel

Tudo é calculado no app a partir das duas listagens da API:

| Indicador | Cálculo |
|---|---|
| Produtos | total de itens ativos |
| +N este mês | itens com `criado_em` no mês corrente |
| Em estoque | soma de `quantidade × valor_produto` |
| Baixo qtde. | itens com quantidade ≤ `LIMITE_ESTOQUE_BAIXO` (`src/theme.ts`, hoje 5) |
| Notas fiscais | total, quantas no mês, e a divisão entre entradas e saídas |
| Atividades recentes | últimos produtos e notas ordenados por `criado_em` |

Os atalhos levam a: **Nova nota** → formulário de nota; **Entrada** → novo
produto; **Saída** → nota já com o tipo `SAIDA`; **Consultar** → aba Estoque.

---

## Banco de dados

Cinco tabelas: três de dados e duas de log. Tudo em PostgreSQL, com chaves
primárias `GENERATED ALWAYS AS IDENTITY` e autoria registrada por FK para
`USUARIOS`.

```
USUARIOS ──┬──< ESTOQUE ──────< ESTOQUE_LOG
           │        │                │
           ├────────┴────────────────┘      (CRIADO_POR / MODIFICADO_POR)
           │
           ├──< NOTA_FISCAL ──< NOTA_FISCAL_LOG
           │        │                │
           └────────┴────────────────┘
           │
           └──< USUARIOS (CRIADO_POR, auto-referência)
```

### `USUARIOS`

| Coluna | Tipo | Observação |
|---|---|---|
| `ID` | `INTEGER` identity | PK |
| `NOME` | `VARCHAR(100)` | |
| `SENHA` | `TEXT` | hash bcrypt, nunca texto puro |
| `USUARIO` | `VARCHAR(50)` | **único** |
| `EMAIL` | `VARCHAR(150)` | **único**, usado no login |
| `CRIADO_POR` | `INTEGER` | FK para `USUARIOS` — nulo no primeiro usuário |
| `CRIADO_EM` | `TIMESTAMP` | |

### `ESTOQUE`

| Coluna | Tipo | Observação |
|---|---|---|
| `ID` | `INTEGER` identity | PK |
| `DESCRICAO` | `VARCHAR(255)` | |
| `QUANTIDADE` | `INTEGER` | |
| `VALOR_PRODUTO` | `NUMERIC(14,2)` | valor unitário |
| `CRIADO_POR` | `INTEGER` | FK para `USUARIOS` |
| `CRIADO_EM` | `TIMESTAMP` | |
| `ALTERADO_EM` | `TIMESTAMP` | nulo até a primeira edição |
| `EXCLUIDO_EM` | `TIMESTAMP` | exclusão lógica; nulo = ativo |

### `NOTA_FISCAL`

| Coluna | Tipo | Observação |
|---|---|---|
| `ID` | `INTEGER` identity | PK |
| `NUMERO` | `VARCHAR(50)` | |
| `SERIE` | `VARCHAR(10)` | |
| `TIPO` | `VARCHAR(10)` | `CHECK` aceita só `ENTRADA` ou `SAIDA` |
| `FORNECEDOR` | `VARCHAR(255)` | |
| `CNPJ` | `VARCHAR(14)` | só dígitos |
| `VALOR_TOTAL` | `NUMERIC(14,2)` | |
| `DATA_EMISSAO` | `DATE` | |
| `ARQUIVO_CHAVE` | `TEXT` | chave do PDF no bucket; nulo quando a nota foi cadastrada sem arquivo |
| `ARQUIVO_NOME` | `VARCHAR(255)` | nome original do arquivo enviado |
| `ARQUIVO_TAMANHO` | `INTEGER` | bytes |
| `ARQUIVO_HASH` | `CHAR(64)` | SHA-256 do PDF |
| `CRIADO_POR` | `INTEGER` | FK para `USUARIOS` |
| `CRIADO_EM` / `ALTERADO_EM` / `EXCLUIDO_EM` | `TIMESTAMP` | |

Há um **índice único parcial** em `(NUMERO, SERIE, CNPJ) WHERE EXCLUIDO_EM IS
NULL`: impede duas notas ativas iguais do mesmo emitente, mas permite
recadastrar a mesma nota depois de uma exclusão.

### `ESTOQUE_LOG` e `NOTA_FISCAL_LOG`

Mesmo formato nas duas, mudando só a FK (`ESTOQUE_ID` / `NOTA_FISCAL_ID`):

| Coluna | Tipo | Observação |
|---|---|---|
| `ID` | `INTEGER` identity | PK |
| `ESTOQUE_ID` / `NOTA_FISCAL_ID` | `INTEGER` | FK para o registro alterado |
| `COLUNA` | `VARCHAR(100)` | qual campo mudou |
| `VALOR_ANTERIOR` | `TEXT` | nulo na criação |
| `VALOR_NOVO` | `TEXT` | |
| `MODIFICADO_POR` | `INTEGER` | FK para `USUARIOS` |
| `MODIFICADO_EM` | `TIMESTAMP` | |

O DDL completo das cinco tabelas está em
`estoke-api/docker/postgres/init/01-schema.sql` e é executado **automaticamente**
pelo container do PostgreSQL na primeira vez que o volume é criado — não há passo
manual de criação de tabelas. Scripts novos no mesmo diretório rodam em ordem
alfabética (`02-...`, `03-...`), também só na primeira subida; para reaplicar tudo
do zero use `pnpm db:reset` (apaga o volume e recria).

---

## Como rodar

### API

Pré-requisito: **Docker Desktop** (ou Docker Engine + Compose v2) rodando.

```bash
cd estoke-api
pnpm install
```

Copie `.env.example` para `.env`. Os valores já vêm prontos para o Docker local;
só troque a senha do banco e o segredo do JWT:

```
SERVER_PORT=8085

DB_HOST=localhost
DB_PORT=5432
DB_NAME=estoke
DB_USER=estoke
DB_PASSWORD=<senha do banco local>
DB_SSL=false

EMPRESA_CNPJ=<CNPJ da empresa, 14 dígitos>
EMPRESA_RAZAO_SOCIAL=<razão social>

JWT_SECRET=<segredo longo e aleatório>
JWT_EXPIRES_IN=1d

ADMINER_PORT=8080
```

Gerando um segredo:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

O mesmo `.env` alimenta o `docker-compose.yml`: `DB_NAME`, `DB_USER` e
`DB_PASSWORD` viram as credenciais do container na primeira subida. O compose
recusa subir sem `DB_PASSWORD`, e a API não sobe sem `JWT_SECRET` (mínimo 16
caracteres) nem sem as variáveis do banco.

`DB_SSL` aceita `false` (padrão, Postgres em Docker), `true` (TLS validando o
certificado) ou `no-verify` (TLS sem validar) — este último serve para bancos
gerenciados que exigem TLS com certificado próprio.

`EMPRESA_CNPJ` é o CNPJ de quem usa o sistema: é ele que diz se uma nota lida é
de entrada ou de saída. Sem ele a API sobe normalmente, só não classifica o
tipo na análise automática.

Suba o banco e rode a API:

```bash
pnpm db:up     # sobe o PostgreSQL em container e cria o schema
pnpm dev       # API em http://localhost:8085
```

#### Se a porta 5432 já estiver em uso

Máquinas com PostgreSQL instalado nativamente já escutam na 5432. Nesse caso o
container sobe normalmente, mas quem responde em `localhost:5432` pode ser o
PostgreSQL da máquina — o sintoma é erro de autenticação (`28P01`) mesmo com a
senha correta. Troque a porta no `.env` e recrie o container:

```
DB_PORT=5433
```

```bash
pnpm db:down && pnpm db:up
```

Isso muda só a porta publicada no host; dentro do compose a API continua
falando com `db:5432`.

#### Rodando tudo em container

```bash
pnpm docker:up     # build da imagem + db + api
pnpm docker:logs
pnpm docker:down
```

No perfil `app` o `DB_HOST` passa a ser `db` (nome do serviço na rede do
compose) — o compose já cuida disso, não mexa no `.env`.

#### Scripts de banco

| Comando | O que faz |
|---|---|
| `pnpm db:up` | Sobe só o PostgreSQL (`docker compose up -d db`) |
| `pnpm db:stop` | Para o container sem apagar os dados |
| `pnpm db:down` | Derruba os containers (volume preservado) |
| `pnpm db:reset` | **Apaga o volume** e recria o banco do zero, reaplicando o DDL |
| `pnpm db:logs` | Acompanha o log do PostgreSQL |
| `pnpm db:psql` | Abre o `psql` dentro do container |
| `pnpm demo:up` / `pnpm demo:down` | Sobem/derrubam o dublê local do bucket (S3 Ninja) |
| `pnpm demo:r2` | Demonstra o bucket: sobe um PDF, assina o link e baixa de volta |

Banco que **já existia** antes de uma mudança de schema precisa da migração
correspondente — o `01-schema.sql` só roda na primeira subida do volume:

```bash
docker compose exec -T db psql -U estoke -d estoke \
  < docker/postgres/migrations/001-nota-fiscal-arquivo.sql
```

Para um cliente web do banco (Adminer em `http://localhost:8080`):

```bash
docker compose --profile tools up -d adminer
```

Sistema `PostgreSQL`, servidor `db`, e usuário/senha/base do `.env`.

Com o banco vazio, o primeiro usuário é criado pelo endpoint público
`POST /usuarios/` — a partir daí o cadastro já registra quem criou quem.

### Mobile

```bash
cd estoke-mobile
npm install
npm start
```

O endereço da API fica em `.env` (copie de `.env.example`):

```
EXPO_PUBLIC_API_URL=http://localhost:8085
```

`localhost` só funciona no navegador (`npm run web`). **Em celular físico troque
pelo IP da sua máquina na rede** (ex.: `http://192.168.0.12:8085`) — no aparelho,
`localhost` é o próprio aparelho. No emulador Android o host da máquina é
`10.0.2.2`. Descubra o IP com `ipconfig`.

---

## Documentação do projeto

Os documentos de planejamento e gestão do Estokê ficam em
[`estoke-api/docs/`](estoke-api/docs/). São eles que descrevem o produto, a
equipe e o processo por trás do que está implementado neste repositório.

| Documento | O que traz |
|---|---|
| [Estokê — BMC e Proposta de Valor](estoke-api/docs/Estoke%20BMC%20Proposta%20de%20Valor.pdf) | Business Model Canvas e Value Proposition Canvas: problema e oportunidade, segmentação de clientes, dores e ganhos, diferenciais, estratégia de comercialização e modelo de monetização |
| [Plano de Gerenciamento de Pessoas](estoke-api/docs/Plano%20de%20Gerenciamento%20de%20Pessoas%20Estoke.pdf) | Identificação do projeto, público-alvo, funcionalidades previstas, estrutura da equipe e os papéis de cada integrante |
| [Plano de Gerenciamento da Qualidade](estoke-api/docs/Plano%20de%20Gerenciamento%20da%20Qualidade.pdf) | Características e métricas de qualidade, estratégia de garantia (SQA) e de testes, tratamento de defeitos e critérios de aceitação |
| [Matriz Operacional e 5W2H](estoke-api/docs/Matriz%20Operacional%20-%205W2H.pdf) | 20 tarefas do sistema na matriz operacional (público, tipo e canal de comunicação) e detalhadas em 5W2H |
| [Matriz de Riscos](estoke-api/docs/Matriz%20Riscos%20Projeto%20Estoke.pdf) | 30 riscos do projeto avaliados por probabilidade × impacto, em escala de 1 a 5 |
| [Elaboração de custos](estoke-api/docs/Elabora%C3%A7%C3%A3o%20de%20custos.pdf) | CAPEX e OPEX: equipamentos, valor/hora da equipe, ferramentas de desenvolvimento e design, hospedagem e banco |
| [Início do ERP](estoke-api/docs/In%C3%ADcio%20do%20ERP.pdf) | Protótipo da tela inicial — é o painel que o app implementa na aba **Início** |

### Publicações no LinkedIn

A equipe documentou o andamento do Estokê em posts públicos:

| Integrante | Publicações |
|---|---|
| **Felipe Gabriel Loose** — Front-end | [Publicação](https://lnkd.in/p/d3QgfQeK) |
| **Victor Macedo** — Analista de Requisitos | [1](https://lnkd.in/p/dF838HwZ) · [2](https://lnkd.in/p/dEAPwNDc) |
| **Lucas Matheus** — Back-end | [1](https://lnkd.in/p/dBSbGzfT) · [2](https://lnkd.in/p/dM5c8eVq) · [3](https://lnkd.in/p/dPjkK72X) |
| **João Nogueira** — Scrum Master | [1](https://lnkd.in/p/dcEWAaKq) · [2](https://lnkd.in/p/dmuZVVCw) · [3](https://lnkd.in/p/dB4knp-E) |

---

## Pontos em aberto

- **`typeorm` está no `package.json` da API mas não é usado** em lugar nenhum —
  todo o acesso a dados é SQL cru com `pg`. Pode ser removido.
- **Não há logout de verdade**: o token simplesmente expira em `JWT_EXPIRES_IN`.
  Invalidar antes disso exigiria uma tabela de sessões ou uma blacklist.
- **`USUARIOS` não tem tabela de log** — o cadastro de usuário só guarda
  `CRIADO_POR` e `CRIADO_EM`. Criar `USUARIOS_LOG` no mesmo formato faria o
  módulo passar a usar o helper compartilhado.
- **Nota fiscal não movimenta estoque.** São dois cadastros independentes; dar
  entrada ou baixa continua sendo feito pelo módulo de estoque.
- **O `cors()` está aberto para qualquer origem.** Em produção vale restringir
  com `cors({ origin: ... })`.
- **A limpeza de `pendentes/` depende de regra no painel do R2.** O código sobe
  o PDF como pendente e apaga quando a nota é cadastrada, mas quem desiste do
  formulário deixa o objeto lá até a regra de ciclo de vida apagar.
- **O app ainda não abre o PDF guardado.** O `GET /notas-fiscais/:id/arquivo`
  já devolve o link e o `tem_arquivo` já vem na listagem; falta o botão na tela
  de notas.
- **Retenção do documento fiscal não está definida.** Antes de criar regra de
  exclusão para `notas/`, vale confirmar o prazo legal de guarda com o setor
  fiscal/contábil.
