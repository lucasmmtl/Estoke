import { createHash, randomUUID } from "node:crypto";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { injectable } from "tsyringe";
import type {
  ArquivoGuardado,
  ArquivoParaGuardar,
  DestinoNotaFiscal,
  IArmazenamentoNotas,
} from "../../domain/services/IArmazenamentoNotas.js";
import { armazenamentoConfig } from "../../../../shared/config/armazenamento.js";
import { ErroDeAplicacao } from "../../../../shared/errors/ErroDeAplicacao.js";

/** Prefixo do que ainda não virou nota cadastrada. */
export const PREFIXO_PENDENTE = "pendentes/";

/** Metadados gravados junto do objeto; voltam em minúsculo no HeadObject. */
const META_NOME = "nome-original";
const META_HASH = "sha256";

/**
 * Guarda o PDF das notas no Cloudflare R2.
 *
 * O R2 é S3-compatível, então quem fala com ele é o SDK da AWS — trocar por S3,
 * MinIO ou qualquer outro compatível é só mudar o endpoint.
 */
@injectable()
export class R2ArmazenamentoNotas implements IArmazenamentoNotas {
  readonly habilitado = armazenamentoConfig.habilitado;

  /** Criado sob demanda: sem configuração, nem cliente existe. */
  private cliente: S3Client | null = null;

  private conectar(): { s3: S3Client; bucket: string; validadeLink: number } {
    if (!armazenamentoConfig.habilitado) {
      throw new ErroDeAplicacao(
        "O armazenamento de arquivos não está configurado nesta instalação.",
        503,
      );
    }

    this.cliente ??= new S3Client({
      // O R2 não trabalha com regiões: "auto" é o valor que a Cloudflare pede.
      region: "auto",
      endpoint: armazenamentoConfig.endpoint,
      // R2 serve o bucket no caminho da URL, não no subdomínio.
      forcePathStyle: true,
      credentials: {
        accessKeyId: armazenamentoConfig.accessKeyId,
        secretAccessKey: armazenamentoConfig.secretAccessKey,
      },
      // O SDK passou a mandar checksum CRC32 em toda requisição, e o R2 recusa.
      // WHEN_REQUIRED volta ao comportamento que o R2 entende.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });

    return {
      s3: this.cliente,
      bucket: armazenamentoConfig.bucket,
      validadeLink: armazenamentoConfig.validadeLink,
    };
  }

  async guardarPendente(arquivo: ArquivoParaGuardar): Promise<ArquivoGuardado> {
    const { s3, bucket } = this.conectar();

    const hash = createHash("sha256").update(arquivo.conteudo).digest("hex");
    const chave = `${PREFIXO_PENDENTE}${randomUUID()}.pdf`;

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: chave,
        Body: arquivo.conteudo,
        ContentType: "application/pdf",
        Metadata: {
          [META_NOME]: nomeSeguroParaMetadado(arquivo.nomeArquivo),
          [META_HASH]: hash,
        },
      }),
    );

    return {
      chave,
      nome: arquivo.nomeArquivo,
      tamanho: arquivo.conteudo.byteLength,
      hash,
    };
  }

  async efetivar(
    chavePendente: string,
    destino: DestinoNotaFiscal,
  ): Promise<ArquivoGuardado> {
    const { s3, bucket } = this.conectar();

    if (!chavePendente.startsWith(PREFIXO_PENDENTE)) {
      throw new ErroDeAplicacao(
        "Esse arquivo não veio da análise desta nota.",
      );
    }

    const original = await this.descrever(chavePendente);

    if (!original) {
      throw new ErroDeAplicacao(
        "O PDF enviado na análise não está mais disponível. Faça a análise de novo antes de cadastrar.",
      );
    }

    const chaveFinal = montarChaveDefinitiva(destino);

    await s3.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: chaveFinal,
        CopySource: `${bucket}/${chavePendente}`,
        // COPY mantém os metadados (nome original e hash) do objeto de origem.
        MetadataDirective: "COPY",
      }),
    );

    // O pendente já cumpriu o papel. Se a remoção falhar, a regra de ciclo de
    // vida do bucket limpa depois — não é motivo para derrubar o cadastro.
    await s3
      .send(new DeleteObjectCommand({ Bucket: bucket, Key: chavePendente }))
      .catch((erro: unknown) => {
        console.error("Falha ao remover o PDF pendente:", erro);
      });

    return { ...original, chave: chaveFinal };
  }

  async linkTemporario(
    chave: string,
  ): Promise<{ url: string; expiraEm: Date }> {
    const { s3, bucket, validadeLink } = this.conectar();

    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: chave }),
      { expiresIn: validadeLink },
    );

    return { url, expiraEm: new Date(Date.now() + validadeLink * 1000) };
  }

  async remover(chave: string): Promise<void> {
    const { s3, bucket } = this.conectar();

    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: chave }));
  }

  /** Dados do objeto, ou null quando ele não existe mais no bucket. */
  private async descrever(chave: string): Promise<ArquivoGuardado | null> {
    const { s3, bucket } = this.conectar();

    try {
      const objeto = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: chave }),
      );

      return {
        chave,
        nome: objeto.Metadata?.[META_NOME] ?? "nota.pdf",
        tamanho: objeto.ContentLength ?? 0,
        hash: objeto.Metadata?.[META_HASH] ?? "",
      };
    } catch (erro: unknown) {
      if (naoEncontrado(erro)) return null;
      throw erro;
    }
  }
}

function naoEncontrado(erro: unknown): boolean {
  if (typeof erro !== "object" || erro === null) return false;

  const nome = (erro as { name?: string }).name;
  const status = (erro as { $metadata?: { httpStatusCode?: number } }).$metadata
    ?.httpStatusCode;

  return nome === "NotFound" || nome === "NoSuchKey" || status === 404;
}

/**
 * Metadado de objeto S3 viaja em cabeçalho HTTP, que só aceita ASCII. Nome de
 * arquivo com acento ("nota fiscal março.pdf") quebraria a requisição.
 */
function nomeSeguroParaMetadado(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "_")
    .slice(0, 180);
}

/**
 * Chave definitiva: notas/<ano>/<mês>/<cnpj>-<número>-<série>.pdf
 *
 * Parece caminho de pasta, mas é só o nome do objeto. O prefixo por competência
 * é o que permite listar "as notas de novembro" sem varrer o bucket inteiro.
 */
function montarChaveDefinitiva(destino: DestinoNotaFiscal): string {
  const [ano, mes] = destino.dataEmissao.split("-");

  const numero = apenasSeguro(destino.numero);
  const serie = apenasSeguro(destino.serie);

  return `notas/${ano}/${mes}/${destino.cnpj}-${numero}-${serie}.pdf`;
}

function apenasSeguro(valor: string): string {
  return valor.replace(/[^A-Za-z0-9]/g, "").slice(0, 20) || "sem";
}
