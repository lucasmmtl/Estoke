import { inject, injectable } from "tsyringe";
import type { INotaFiscalRepository } from "../../domain/repositories/INotaFiscalRepository.js";
import type {
  ArquivoGuardado,
  IArmazenamentoNotas,
} from "../../domain/services/IArmazenamentoNotas.js";
import type { CreateNotaFiscalDTO } from "../schemas/NotaFiscalSchemas.js";
import { ErroDeAplicacao } from "../../../../shared/errors/ErroDeAplicacao.js";

const NOTA_FISCAL_DUPLICADA = "23505";

@injectable()
export class CreateNotaFiscalUseCase {
  constructor(
    @inject("NotaFiscalRepository")
    private notaFiscalRepository: INotaFiscalRepository,
    @inject("ArmazenamentoNotas")
    private armazenamentoNotas: IArmazenamentoNotas,
  ) {}

  async execute(data: CreateNotaFiscalDTO): Promise<any> {
    // O PDF sai de "pendente" e assume a chave definitiva antes do INSERT,
    // porque é essa chave que vai para o banco.
    const arquivo = await this.efetivarArquivo(data);

    try {
      await this.notaFiscalRepository.CreateNotaFiscal({
        ...data,
        ...(arquivo ? { arquivo } : {}),
      });

      return {
        message: "Nota fiscal cadastrada com sucesso!",
      };
    } catch (error) {
      console.error(error);

      // O arquivo já foi promovido, mas a nota não nasceu: desfaz para o bucket
      // não ficar com um PDF que nenhuma nota referencia.
      if (arquivo) await this.descartar(arquivo.chave);

      if (
        error instanceof Error &&
        "code" in error &&
        error.code === NOTA_FISCAL_DUPLICADA
      ) {
        // 409: o pedido está correto, mas essa nota já foi cadastrada
        throw new ErroDeAplicacao(
          "Essa nota já foi cadastrada: mesmo número, série e CNPJ.",
          409,
        );
      }

      throw new Error("Erro ao cadastrar a nota fiscal");
    }
  }

  private async efetivarArquivo(
    data: CreateNotaFiscalDTO,
  ): Promise<ArquivoGuardado | null> {
    if (!data.arquivoChave) return null;

    if (!this.armazenamentoNotas.habilitado) {
      throw new ErroDeAplicacao(
        "O armazenamento de arquivos não está configurado nesta instalação.",
        503,
      );
    }

    return this.armazenamentoNotas.efetivar(data.arquivoChave, {
      cnpj: data.cnpj,
      numero: data.numero,
      serie: data.serie,
      dataEmissao: data.dataEmissao,
    });
  }

  private async descartar(chave: string): Promise<void> {
    try {
      await this.armazenamentoNotas.remover(chave);
    } catch (error) {
      // Órfão no bucket é problema menor que mascarar o erro do cadastro.
      console.error("Falha ao remover o PDF da nota que não foi criada:", error);
    }
  }
}
