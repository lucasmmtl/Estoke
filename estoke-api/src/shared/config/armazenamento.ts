/**
 * Bucket onde ficam os PDFs das notas fiscais (Cloudflare R2).
 *
 * Sem as variáveis configuradas a API continua subindo e a análise do DANFE
 * segue funcionando — só não guarda o arquivo. É o mesmo princípio do
 * EMPRESA_CNPJ: falta de configuração não derruba o sistema, limita o recurso.
 *
 * O R2 fala a API S3, então um servidor compatível (S3 Ninja, MinIO) serve de
 * dublê em desenvolvimento: basta apontar R2_ENDPOINT para ele.
 */

/** Quanto tempo o link de download fica de pé, em segundos. */
const VALIDADE_LINK_PADRAO = 5 * 60;

const VALIDADE_LINK_MAXIMA = 7 * 24 * 60 * 60; // limite do protocolo

type ArmazenamentoConfig =
  | { habilitado: false }
  | {
      habilitado: true;
      endpoint: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      validadeLink: number;
    };

function texto(variavel: string): string | null {
  return process.env[variavel]?.trim() || null;
}

function carregarValidadeLink(): number {
  const bruto = texto("R2_LINK_EXPIRA_EM");

  if (!bruto) return VALIDADE_LINK_PADRAO;

  const segundos = Number(bruto);

  if (!Number.isInteger(segundos) || segundos < 30) {
    throw new Error(
      "R2_LINK_EXPIRA_EM precisa ser um número inteiro de segundos, no mínimo 30.",
    );
  }

  if (segundos > VALIDADE_LINK_MAXIMA) {
    throw new Error(
      "R2_LINK_EXPIRA_EM não pode passar de 7 dias — é o limite da URL assinada.",
    );
  }

  return segundos;
}

function carregar(): ArmazenamentoConfig {
  const contaR2 = texto("R2_ACCOUNT_ID");
  const endpointManual = texto("R2_ENDPOINT");
  const accessKeyId = texto("R2_ACCESS_KEY_ID");
  const secretAccessKey = texto("R2_SECRET_ACCESS_KEY");
  const bucket = texto("R2_BUCKET");

  const preenchidas = [
    contaR2 ?? endpointManual,
    accessKeyId,
    secretAccessKey,
    bucket,
  ].filter(Boolean).length;

  // Nada configurado: o recurso fica desligado, sem reclamar.
  if (preenchidas === 0) return { habilitado: false };

  // Configuração pela metade é erro de quem subiu a API, não do usuário.
  if (preenchidas < 4) {
    throw new Error(
      "Para guardar o PDF das notas defina R2_ACCOUNT_ID (ou R2_ENDPOINT), " +
        "R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY e R2_BUCKET. " +
        "Deixe todas em branco para rodar sem o armazenamento.",
    );
  }

  return {
    habilitado: true,
    endpoint: endpointManual ?? `https://${contaR2}.r2.cloudflarestorage.com`,
    bucket: bucket!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    validadeLink: carregarValidadeLink(),
  };
}

export const armazenamentoConfig: ArmazenamentoConfig = carregar();
