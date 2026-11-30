import z from "zod";
import { TipoNotaFiscalSchema } from "./NotaFiscalSchemas.js";

export const TAMANHO_MAXIMO_PDF = 10 * 1024 * 1024; // 10 MB

const TIPOS_ACEITOS = ["application/pdf", "application/octet-stream"];

/** Todo PDF começa com a assinatura "%PDF" — mais confiável que o mimetype. */
const ASSINATURA_PDF = "%PDF";

/** Valida o arquivo que chegou no upload antes de tentar abrir o PDF. */
export const ArquivoNotaFiscalSchema = z.object({
  nomeArquivo: z.string().trim().min(1, "Nome do arquivo é obrigatório!"),
  tipoConteudo: z
    .string()
    .refine((valor) => TIPOS_ACEITOS.includes(valor), "Envie o DANFE em PDF!"),
  conteudo: z
    .instanceof(Buffer)
    .refine((buffer) => buffer.length > 0, "Arquivo vazio!")
    .refine(
      (buffer) => buffer.length <= TAMANHO_MAXIMO_PDF,
      "O arquivo passa de 10 MB!",
    )
    .refine(
      (buffer) => buffer.subarray(0, 4).toString("latin1") === ASSINATURA_PDF,
      "O arquivo enviado não é um PDF!",
    ),
});

export type ArquivoNotaFiscalDTO = z.infer<typeof ArquivoNotaFiscalSchema>;

/** Um item da tabela "DADOS DO PRODUTO / SERVICO" do DANFE. */
export type ItemNotaFiscalLido = {
  codigo: string;
  descricao: string;
  ncm: string;
  cst: string;
  cfop: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
};

export type ParteNotaFiscal = {
  cnpj: string | null;
  razaoSocial: string | null;
};

/**
 * O que foi lido do PDF, campo a campo, com o que não foi encontrado em null.
 * O cadastro nunca acontece aqui: a análise devolve, o usuário confere.
 */
export type NotaFiscalLida = {
  chaveAcesso: string | null;
  numero: string | null;
  serie: string | null;
  modelo: string | null;
  naturezaOperacao: string | null;
  dataEmissao: string | null;
  emitente: ParteNotaFiscal;
  destinatario: ParteNotaFiscal;
  tipo: z.infer<typeof TipoNotaFiscalSchema> | null;
  valorTotalProdutos: number | null;
  valorFrete: number | null;
  valorTotalNota: number | null;
  itens: ItemNotaFiscalLido[];
};

/** Campos prontos para o POST /notas-fiscais/, quando deu para preencher. */
export type SugestaoCadastro = {
  numero: string;
  serie: string;
  tipo: z.infer<typeof TipoNotaFiscalSchema>;
  fornecedor: string;
  cnpj: string;
  valorTotal: number;
  dataEmissao: string;
};

export type AvisoAnalise = {
  campo: string;
  message: string;
};

/**
 * O PDF guardado no bucket enquanto o usuário confere o formulário. A `chave`
 * volta no `POST /notas-fiscais/` para a nota ficar com o documento original.
 */
export type AnexoAnalise = {
  chave: string;
  nome: string;
  tamanho: number;
};

export type AnaliseNotaFiscal = {
  arquivo: string;
  nota: NotaFiscalLida;
  /** null quando falta algum campo obrigatório — os avisos dizem o quê. */
  sugestao: SugestaoCadastro | null;
  /** null quando o armazenamento está desligado ou o envio falhou. */
  anexo: AnexoAnalise | null;
  avisos: AvisoAnalise[];
};
