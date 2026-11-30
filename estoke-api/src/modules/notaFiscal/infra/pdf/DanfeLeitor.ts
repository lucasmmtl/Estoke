import { extractText, getDocumentProxy } from "unpdf";
import type { ILeitorNotaFiscal } from "../../domain/services/ILeitorNotaFiscal.js";
import type {
  ItemNotaFiscalLido,
  NotaFiscalLida,
} from "../../applications/schemas/AnaliseNotaFiscalSchemas.js";
import {
  dataBrasileiraParaIso,
  lerChaveAcesso,
  numeroBrasileiro,
  somenteDigitos,
} from "../../../../shared/fiscal/documentos.js";

/**
 * Lê um DANFE em PDF.
 *
 * O extrator devolve o texto célula a célula: o rótulo numa linha e o valor na
 * linha seguinte. Por isso a leitura é feita por âncoras ("o que vem depois de
 * DATA DA EMISSAO") e não por posição na página.
 *
 * A fonte mais confiável é a chave de acesso: ela carrega CNPJ do emitente,
 * série, número e competência em posição fixa, sem depender do layout de cada
 * emissor. Os rótulos impressos entram como complemento e como alternativa.
 */

/** Uma linha de item: ... NCM(8) CST CFOP UN QUANT VLR_UNIT VLR_TOTAL [...] */
const LINHA_ITEM =
  /^(\S+)\s+(.+?)\s+(\d{8})\s+(\d{2,3})\s+(\d{4})\s+([A-Za-zÀ-ÿ]{1,6})\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)(?:\s+[\d.,]+)*$/;

/** 44 dígitos, soltos ou em grupos de 4. */
const CHAVE_ACESSO = /(?:\d{4}[\s.]*){11}|\d{44}/;

const CNPJ_FORMATADO = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/;

function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
}

export class DanfeLeitor implements ILeitorNotaFiscal {
  async extrairTexto(conteudo: Buffer): Promise<string> {
    const pdf = await getDocumentProxy(new Uint8Array(conteudo));
    const { text } = await extractText(pdf, { mergePages: true });

    return text;
  }

  async ler(conteudo: Buffer): Promise<NotaFiscalLida> {
    const texto = await this.extrairTexto(conteudo);
    const linhas = texto
      .split(/\r?\n/)
      .map((linha) => linha.trim())
      .filter((linha) => linha.length > 0);
    const normalizadas = linhas.map(semAcento);

    // ---- âncoras -------------------------------------------------------
    const indiceDe = (rotulo: string, apartirDe = 0): number => {
      const alvo = semAcento(rotulo);

      return normalizadas.findIndex(
        (linha, indice) => indice >= apartirDe && linha.endsWith(alvo),
      );
    };

    const valorApos = (rotulo: string, apartirDe = 0): string | null => {
      const indice = indiceDe(rotulo, apartirDe);

      if (indice < 0) return null;

      return linhas[indice + 1] ?? null;
    };

    // ---- chave de acesso ------------------------------------------------
    const chaveBruta = texto.match(CHAVE_ACESSO)?.[0];
    const chaveAcesso = chaveBruta ? somenteDigitos(chaveBruta) : null;
    const dadosDaChave =
      chaveAcesso?.length === 44 ? lerChaveAcesso(chaveAcesso) : null;

    // ---- identificação da nota ------------------------------------------
    const numeroImpresso = texto.match(/N[.ºo°]{0,2}\s*(\d{3,9})/)?.[1];
    const serieImpressa = texto.match(/S[EÉ]RIE\s*(\d{1,3})/i)?.[1];

    const numero = dadosDaChave
      ? String(Number(dadosDaChave.numero))
      : numeroImpresso
        ? String(Number(numeroImpresso))
        : null;

    const serie = dadosDaChave
      ? String(Number(dadosDaChave.serie))
      : serieImpressa
        ? String(Number(serieImpressa))
        : null;

    // ---- emitente --------------------------------------------------------
    // o canhoto sempre começa com "RECEBEMOS DE <emitente> OS PRODUTOS..."
    const razaoEmitente =
      texto.match(/RECEBEMOS\s+DE\s+(.+?)\s+OS\s+PRODUTOS/i)?.[1]?.trim() ??
      valorApos("IDENTIFICACAO DO EMITENTE");

    const cnpjEmitente =
      dadosDaChave?.cnpjEmitente ??
      (() => {
        const indiceDestinatario = indiceDe("DESTINATARIO / REMETENTE");
        const antesDoDestinatario = linhas
          .slice(0, indiceDestinatario < 0 ? linhas.length : indiceDestinatario)
          .join("\n");

        const encontrado = antesDoDestinatario.match(CNPJ_FORMATADO)?.[0];

        return encontrado ? somenteDigitos(encontrado) : null;
      })();

    // ---- destinatário ----------------------------------------------------
    const inicioDestinatario = indiceDe("DESTINATARIO / REMETENTE");
    const buscaDestinatario = inicioDestinatario < 0 ? 0 : inicioDestinatario;

    const razaoDestinatario = valorApos("NOME / RAZAO SOCIAL", buscaDestinatario);

    const cnpjDestinatarioBruto =
      valorApos("CNPJ / CPF", buscaDestinatario) ??
      linhas
        .slice(buscaDestinatario)
        .join("\n")
        .match(CNPJ_FORMATADO)?.[0] ??
      null;

    const cnpjDestinatario = cnpjDestinatarioBruto
      ? somenteDigitos(cnpjDestinatarioBruto)
      : null;

    // ---- datas e valores --------------------------------------------------
    const dataEmissao =
      dataBrasileiraParaIso(
        valorApos("DATA DA EMISSAO", buscaDestinatario) ?? undefined,
      ) ??
      dataBrasileiraParaIso(
        texto.match(/(\d{2}\/\d{2}\/\d{4})/)?.[1] ?? undefined,
      );

    const valorTotalNota = numeroBrasileiro(
      valorApos("VALOR TOTAL DA NOTA") ?? undefined,
    );
    const valorTotalProdutos = numeroBrasileiro(
      valorApos("VALOR TOTAL DOS PRODUTOS") ?? undefined,
    );
    const valorFrete = numeroBrasileiro(
      valorApos("VALOR DO FRETE") ?? undefined,
    );

    const naturezaOperacao = valorApos("NATUREZA DA OPERACAO");

    // ---- itens -------------------------------------------------------------
    const itens: ItemNotaFiscalLido[] = [];

    for (const linha of linhas) {
      const partes = linha.match(LINHA_ITEM);

      if (!partes) continue;

      const [
        ,
        codigo,
        descricao,
        ncm,
        cst,
        cfop,
        unidade,
        quantidade,
        valorUnitario,
        valorTotal,
      ] = partes;

      const qtd = numeroBrasileiro(quantidade);
      const unitario = numeroBrasileiro(valorUnitario);
      const total = numeroBrasileiro(valorTotal);

      if (qtd === null || unitario === null || total === null) continue;

      itens.push({
        codigo: codigo!,
        descricao: descricao!.trim(),
        ncm: ncm!,
        cst: cst!,
        cfop: cfop!,
        unidade: unidade!.toUpperCase(),
        quantidade: qtd,
        valorUnitario: unitario,
        valorTotal: total,
      });
    }

    return {
      chaveAcesso,
      numero,
      serie,
      modelo: dadosDaChave?.modelo ?? null,
      naturezaOperacao,
      dataEmissao,
      emitente: {
        cnpj: cnpjEmitente,
        razaoSocial: razaoEmitente ?? null,
      },
      destinatario: {
        cnpj: cnpjDestinatario,
        razaoSocial: razaoDestinatario,
      },
      // quem decide é o use case, comparando com o CNPJ da empresa
      tipo: null,
      valorTotalProdutos,
      valorFrete,
      valorTotalNota,
      itens,
    };
  }
}
