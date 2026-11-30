import Constants from "expo-constants";

import { lerToken } from "./storage";

const PORTA_API_PADRAO = "8085";

/**
 * Dentro do aplicativo, "localhost" aponta para o proprio aparelho - e nao
 * para o computador onde a API esta rodando. Durante o desenvolvimento o
 * Metro ja conhece o endereco do computador na rede, entao reaproveitamos
 * esse host para falar com a API.
 */
function hostDoMetro(): string | null {
  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(":")[0]?.trim();
  if (!host) return null;

  // Com "expo start --tunnel" o host vira um dominio .exp.direct, que serve
  // apenas para o Metro - a API nao responde nele. Nesse caso preferimos
  // manter o que esta configurado no .env.
  const ehEndereco = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === "localhost";
  return ehEndereco ? host : null;
}

function resolverApiUrl(): string {
  const configurada = (
    process.env.EXPO_PUBLIC_API_URL ?? `http://localhost:${PORTA_API_PADRAO}`
  ).replace(/\/+$/, "");

  const host = hostDoMetro();
  if (!host) return configurada;

  // So trocamos o host quando a URL aponta para a propria maquina. Um
  // endereco real (homologacao, producao) e mantido como esta.
  return configurada.replace(
    /^(https?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/i,
    `$1${host}`,
  );
}

export const API_URL = resolverApiUrl();

export type Produto = {
  id: number;
  descricao: string;
  quantidade: number;
  valor_produto: number;
  criado_por: number;
  criado_em: string;
  alterado_em: string | null;
};

export type Nota = {
  id: number;
  numero: string;
  serie: string;
  tipo: "ENTRADA" | "SAIDA";
  fornecedor: string;
  cnpj: string;
  valor_total: number;
  data_emissao: string;
  /** A nota tem o PDF original guardado — o link vem por `linkArquivoNota`. */
  tem_arquivo: boolean;
  criado_por: number;
  criado_em: string;
  alterado_em: string | null;
};

export type Perfil = {
  id: number;
  nome: string;
  usuario: string;
  email: string;
  criado_em: string;
};

export type LinhaLog = {
  id: number;
  coluna: string;
  valor_anterior: string | null;
  valor_novo: string | null;
  modificado_por: number;
  modificado_em: string;
};

export type ItemNotaLido = {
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

export type ParteNota = {
  cnpj: string | null;
  razaoSocial: string | null;
};

export type AvisoAnalise = {
  campo: string;
  message: string;
};

/** Resposta de POST /notas-fiscais/analisar. */
export type AnaliseNota = {
  arquivo: string;
  nota: {
    chaveAcesso: string | null;
    numero: string | null;
    serie: string | null;
    modelo: string | null;
    naturezaOperacao: string | null;
    dataEmissao: string | null;
    emitente: ParteNota;
    destinatario: ParteNota;
    tipo: "ENTRADA" | "SAIDA" | null;
    valorTotalProdutos: number | null;
    valorFrete: number | null;
    valorTotalNota: number | null;
    itens: ItemNotaLido[];
  };
  sugestao: {
    numero: string;
    serie: string;
    tipo: "ENTRADA" | "SAIDA";
    fornecedor: string;
    cnpj: string;
    valorTotal: number;
    dataEmissao: string;
  } | null;
  /**
   * O PDF já guardado no bucket. A `chave` volta no cadastro para a nota ficar
   * com o documento original. Vem `null` quando o armazenamento está desligado.
   */
  anexo: {
    chave: string;
    nome: string;
    tamanho: number;
  } | null;
  avisos: AvisoAnalise[];
};

/** Resposta de GET /notas-fiscais/:id/arquivo. */
export type LinkArquivoNota = {
  nome: string;
  tamanho: number;
  /** URL assinada, de vida curta — não guarde, peça de novo quando precisar. */
  url: string;
  expiraEm: string;
};

/**
 * O conteúdo de um upload, nas duas formas que o fetch do Expo aceita: um
 * Blob (o File que o navegador entrega) ou algo que saiba devolver os bytes
 * do arquivo, que é como mandamos um arquivo do aparelho.
 */
export type ConteudoEnviavel =
  | Blob
  | { name: string; type: string; bytes(): Promise<Uint8Array> };

/** O PDF escolhido pelo usuário, pronto para virar uma parte do multipart. */
export type ArquivoSelecionado = {
  nome: string;
  tipo: string;
  conteudo: ConteudoEnviavel;
};

export class ErroApi extends Error {
  status: number;

  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

async function chamar<T>(
  rota: string,
  opcoes: { metodo?: string; corpo?: unknown; publico?: boolean } = {},
): Promise<T> {
  // Num upload o Content-Type precisa ser montado pelo fetch, que é quem
  // conhece o boundary do multipart — por isso o cabeçalho só vai no JSON.
  const ehFormulario =
    typeof FormData !== "undefined" && opcoes.corpo instanceof FormData;

  const cabecalhos: Record<string, string> = ehFormulario
    ? {}
    : { "Content-Type": "application/json" };

  if (!opcoes.publico) {
    const token = await lerToken();
    if (token) cabecalhos.Authorization = `Bearer ${token}`;
  }

  let resposta: Response;

  try {
    resposta = await fetch(`${API_URL}${rota}`, {
      method: opcoes.metodo ?? "GET",
      headers: cabecalhos,
      body: ehFormulario
        ? (opcoes.corpo as FormData)
        : opcoes.corpo
          ? JSON.stringify(opcoes.corpo)
          : undefined,
    });
  } catch (causa) {
    // a causa importa: "Network request failed" é a API fora do ar ou outra
    // rede; qualquer outra mensagem costuma ser falha no próprio envio.
    const motivo =
      causa instanceof Error && causa.message ? ` (${causa.message})` : "";

    throw new ErroApi(
      0,
      `Não foi possível falar com a API em ${API_URL}${motivo}.`,
    );
  }

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const detalhe = dados?.erros?.[0]?.message ?? dados?.message;
    throw new ErroApi(resposta.status, detalhe ?? "Erro inesperado na API.");
  }

  return dados as T;
}

export const api = {
  login: (email: string, senha: string) =>
    chamar<{ token: string }>("/usuarios/login", {
      metodo: "POST",
      corpo: { email, senha },
      publico: true,
    }),

  cadastrar: (corpo: {
    nome: string;
    usuario: string;
    email: string;
    senha: string;
  }) =>
    chamar<{ message: string }>("/usuarios/", {
      metodo: "POST",
      corpo,
      publico: true,
    }),

  perfil: () => chamar<Perfil>("/usuarios/perfil"),

  produtos: () => chamar<Produto[]>("/estoque/"),

  criarProduto: (corpo: {
    descricao: string;
    quantidade: number;
    valorProduto: number;
  }) => chamar<{ message: string }>("/estoque/", { metodo: "POST", corpo }),

  editarProduto: (
    id: number,
    corpo: { descricao?: string; quantidade?: number; valorProduto?: number },
  ) => chamar<{ message: string }>(`/estoque/${id}`, { metodo: "PUT", corpo }),

  excluirProduto: (id: number) =>
    chamar<{ message: string }>(`/estoque/${id}`, { metodo: "DELETE" }),

  logProduto: (id: number) => chamar<LinhaLog[]>(`/estoque/${id}/log`),

  notas: (tipo?: "ENTRADA" | "SAIDA") =>
    chamar<Nota[]>(`/notas-fiscais/${tipo ? `?tipo=${tipo}` : ""}`),

  /** Lê o PDF da nota e devolve os campos — não cadastra nada. */
  analisarNota: (arquivo: ArquivoSelecionado) => {
    const corpo = new FormData();

    // o conteúdo já vem no formato certo para a plataforma (veja escolherPdf);
    // o cast existe só porque a tipagem do DOM só conhece Blob.
    corpo.append("arquivo", arquivo.conteudo as Blob, arquivo.nome);

    return chamar<AnaliseNota>("/notas-fiscais/analisar", {
      metodo: "POST",
      corpo,
    });
  },

  criarNota: (corpo: {
    numero: string;
    serie: string;
    tipo: "ENTRADA" | "SAIDA";
    fornecedor: string;
    cnpj: string;
    valorTotal: number;
    dataEmissao: string;
    /** Chave devolvida pela análise, para a nota guardar o PDF original. */
    arquivoChave?: string;
  }) => chamar<{ message: string }>("/notas-fiscais/", { metodo: "POST", corpo }),

  /** Link temporário para abrir o PDF original da nota. */
  linkArquivoNota: (id: number) =>
    chamar<LinkArquivoNota>(`/notas-fiscais/${id}/arquivo`),

  excluirNota: (id: number) =>
    chamar<{ message: string }>(`/notas-fiscais/${id}`, { metodo: "DELETE" }),

  logNota: (id: number) => chamar<LinhaLog[]>(`/notas-fiscais/${id}/log`),
};
