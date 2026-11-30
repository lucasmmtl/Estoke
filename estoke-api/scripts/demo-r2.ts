/**
 * Demonstração: guardar o DANFE num bucket (Cloudflare R2).
 *
 * Sobe um PDF, gera um link temporário e baixa de volta. Só isso.
 * Não faz parte da API — é para rodar na mão:  pnpm demo:r2
 *
 * Por padrão fala com o MinIO local (pnpm demo:up), que usa a mesma API S3
 * do R2. Para apontar para o R2 de verdade, preencha R2_* no .env.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  CreateBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import "dotenv/config";

const conta = process.env.R2_ACCOUNT_ID?.trim();

const endpoint = conta
  ? `https://${conta}.r2.cloudflarestorage.com`
  : "http://localhost:9000/s3";

const bucket = process.env.R2_BUCKET?.trim() || "estoke-notas";

const s3 = new S3Client({
  region: "auto", // o R2 não tem região
  endpoint,
  forcePathStyle: true,
  credentials: {
    // sem R2_*, cai nas credenciais de brinquedo do dublê local
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() || "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey:
      process.env.R2_SECRET_ACCESS_KEY?.trim() ||
      "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  },
  // O SDK novo manda checksum em tudo por padrão e isso quebra no R2/MinIO.
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});

const pdf = resolve(
  import.meta.dirname,
  "../samples/notas-fiscais/nf-entrada-12345.pdf",
);

// A chave parece um caminho, mas é só o nome do objeto no bucket.
const chave = "notas/2026/11/nf-entrada-12345.pdf";

async function main(): Promise<void> {
  console.log(`\nBucket: ${bucket} em ${endpoint}\n`);

  // Na vida real o bucket já existe; aqui é para a demo rodar do zero.
  await s3.send(new CreateBucketCommand({ Bucket: bucket })).catch(() => {});

  // 1. subir o PDF
  const conteudo = await readFile(pdf);

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: chave,
      Body: conteudo,
      ContentType: "application/pdf",
    }),
  );

  console.log(`1. PDF enviado (${(conteudo.byteLength / 1024).toFixed(1)} KB)`);
  console.log(`   chave: ${chave}`);
  console.log("   no banco, a NOTA_FISCAL guardaria só essa chave\n");

  // 2. gerar o link temporário — é o que a API devolveria para o app
  const url = await getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: bucket, Key: chave }),
    { expiresIn: 300 },
  );

  console.log("2. Link assinado, válido por 5 minutos:");
  console.log(`   ${url}\n`);

  // 3. baixar pelo link, sem credencial nenhuma
  const resposta = await fetch(url);
  const baixado = await resposta.arrayBuffer();

  console.log(`3. Baixado pelo link: HTTP ${resposta.status}`);
  console.log(
    `   ${baixado.byteLength === conteudo.byteLength ? "mesmo tamanho do original, arquivo íntegro" : "TAMANHO DIFERENTE do original"}\n`,
  );
}

main().catch((erro: unknown) => {
  console.error("\nFalhou. O MinIO está no ar? (pnpm demo:up)\n");
  console.error(erro);
  process.exitCode = 1;
});
