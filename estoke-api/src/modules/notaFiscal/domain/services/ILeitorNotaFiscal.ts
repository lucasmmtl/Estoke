import type { NotaFiscalLida } from "../../applications/schemas/AnaliseNotaFiscalSchemas.js";

/** Converte o conteúdo de um arquivo de nota fiscal no que ele diz. */
export interface ILeitorNotaFiscal {
  /** Texto cru do documento — útil para diagnóstico quando a leitura falha. */
  extrairTexto(conteudo: Buffer): Promise<string>;
  ler(conteudo: Buffer): Promise<NotaFiscalLida>;
}
