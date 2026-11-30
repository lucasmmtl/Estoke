import type { AnaliseNota } from "./api";

/** O formulário de nota, como o usuário vê — valores sempre em texto. */
export type CamposNota = {
  tipo: "ENTRADA" | "SAIDA";
  numero: string;
  serie: string;
  fornecedor: string;
  cnpj: string;
  valorTotal: string;
  dataEmissao: string;
};

/** 13778.6 -> "13778,60" (o campo usa vírgula, como o usuário digita) */
export function paraCampoValor(valor: number): string {
  return valor.toFixed(2).replace(".", ",");
}

/**
 * Traduz o que a análise leu para os campos do formulário.
 *
 * Preenche campo a campo, e não só quando a sugestão veio completa: mesmo uma
 * leitura parcial poupa digitação. O que não foi lido mantém o valor atual.
 */
export function camposDaAnalise(
  analise: AnaliseNota,
  atuais: CamposNota,
): CamposNota {
  const { nota, sugestao } = analise;

  // a outra parte da operação: o emitente numa entrada, o cliente numa saída.
  // Com a sugestão em mãos o backend já resolveu quem é; sem ela, usamos o
  // tipo lido como palpite.
  const contraparte =
    sugestao !== null
      ? { razaoSocial: sugestao.fornecedor, cnpj: sugestao.cnpj }
      : nota.tipo === "SAIDA"
        ? nota.destinatario
        : nota.emitente;

  return {
    tipo: nota.tipo ?? atuais.tipo,
    numero: nota.numero ?? atuais.numero,
    serie: nota.serie ?? atuais.serie,
    fornecedor: contraparte.razaoSocial ?? atuais.fornecedor,
    cnpj: contraparte.cnpj ?? atuais.cnpj,
    valorTotal:
      nota.valorTotalNota !== null
        ? paraCampoValor(nota.valorTotalNota)
        : atuais.valorTotal,
    dataEmissao: nota.dataEmissao ?? atuais.dataEmissao,
  };
}
