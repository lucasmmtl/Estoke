import { Pool, type PoolConfig } from "pg";

const host = process.env.DB_HOST;
const database = process.env.DB_NAME;
const user = process.env.DB_USER;
const password = process.env.DB_PASSWORD;
const port = Number(process.env.DB_PORT ?? "5432");
const modoSsl = (process.env.DB_SSL ?? "false").trim().toLowerCase();

if (!host || !database || !user || !password) {
  throw new Error(
    "Defina DB_HOST, DB_NAME, DB_USER e DB_PASSWORD no .env (veja o .env.example e o docker-compose.yml).",
  );
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("DB_PORT precisa ser uma porta válida entre 1 e 65535.");
}

if (!["false", "true", "no-verify"].includes(modoSsl)) {
  throw new Error(
    "DB_SSL aceita apenas: false (padrão, Postgres em Docker), true (TLS com validação do certificado) ou no-verify (TLS sem validar o certificado).",
  );
}

function configurarSsl(): PoolConfig["ssl"] {
  if (modoSsl === "true") return { rejectUnauthorized: true };
  if (modoSsl === "no-verify") return { rejectUnauthorized: false };
  return false;
}

export const postgres = new Pool({
  host,
  port,
  database,
  user,
  password,
  ssl: configurarSsl(),
});

postgres.on("error", (error) => {
  console.error("Erro inesperado no pool do PostgreSQL:", error);
});
