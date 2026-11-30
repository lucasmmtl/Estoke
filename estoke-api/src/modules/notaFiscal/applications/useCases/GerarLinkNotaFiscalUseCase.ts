import { inject, injectable } from "tsyringe";
import type { INotaFiscalRepository } from "../../domain/repositories/INotaFiscalRepository.js";
import type { IArmazenamentoNotas } from "../../domain/services/IArmazenamentoNotas.js";
import { ErroDeAplicacao } from "../../../../shared/errors/ErroDeAplicacao.js";

export type LinkNotaFiscal = {
  nome: string;
  tamanho: number;
  url: string;
  expiraEm: string;
};

/**
 * Devolve um link temporário para o PDF original da nota.
 *
 * O bucket é privado: ninguém abre o arquivo pela URL direta. O que sai daqui é
 * uma URL assinada, válida por poucos minutos e só para esse arquivo — a
 * credencial do bucket nunca chega ao aplicativo.
 */
@injectable()
export class GerarLinkNotaFiscalUseCase {
  constructor(
    @inject("NotaFiscalRepository")
    private notaFiscalRepository: INotaFiscalRepository,
    @inject("ArmazenamentoNotas")
    private armazenamentoNotas: IArmazenamentoNotas,
  ) {}

  async execute(idNotaFiscal: number): Promise<LinkNotaFiscal> {
    if (!this.armazenamentoNotas.habilitado) {
      throw new ErroDeAplicacao(
        "O armazenamento de arquivos não está configurado nesta instalação.",
        503,
      );
    }

    const arquivo =
      await this.notaFiscalRepository.GetArquivoNotaFiscal(idNotaFiscal);

    if (!arquivo) {
      throw new ErroDeAplicacao(
        "Essa nota não tem PDF guardado.",
        404,
      );
    }

    const { url, expiraEm } = await this.armazenamentoNotas.linkTemporario(
      arquivo.chave,
    );

    return {
      nome: arquivo.nome,
      tamanho: arquivo.tamanho,
      url,
      expiraEm: expiraEm.toISOString(),
    };
  }
}
