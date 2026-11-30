import { inject, injectable } from "tsyringe";
import type { ILeitorNotaFiscal } from "../../domain/services/ILeitorNotaFiscal.js";
import type { IArmazenamentoNotas } from "../../domain/services/IArmazenamentoNotas.js";
import {
  ArquivoNotaFiscalSchema,
  type AnaliseNotaFiscal,
  type AnexoAnalise,
  type ArquivoNotaFiscalDTO,
  type AvisoAnalise,
  type NotaFiscalLida,
  type SugestaoCadastro,
} from "../schemas/AnaliseNotaFiscalSchemas.js";
import { empresaConfig } from "../../../../shared/config/empresa.js";
import { ErroDeAplicacao } from "../../../../shared/errors/ErroDeAplicacao.js";
import {
  chaveAcessoValida,
  cnpjValido,
  formatarCnpj,
} from "../../../../shared/fiscal/documentos.js";

/** Diferença aceita ao conferir somas, em reais (arredondamento do emissor). */
const TOLERANCIA = 0.02;

@injectable()
export class AnalisarNotaFiscalUseCase {
  constructor(
    @inject("LeitorNotaFiscal")
    private leitorNotaFiscal: ILeitorNotaFiscal,
    @inject("ArmazenamentoNotas")
    private armazenamentoNotas: IArmazenamentoNotas,
  ) {}

  async execute(arquivo: ArquivoNotaFiscalDTO): Promise<AnaliseNotaFiscal> {
    const arquivoValidado = ArquivoNotaFiscalSchema.parse(arquivo);
    const { nomeArquivo, conteudo } = arquivoValidado;

    let nota: NotaFiscalLida;

    try {
      nota = await this.leitorNotaFiscal.ler(conteudo);
    } catch (error) {
      console.error(error);

      throw new ErroDeAplicacao(
        "Não foi possível ler o PDF. Confira se o arquivo não está protegido por senha ou se é uma imagem digitalizada.",
      );
    }

    const avisos: AvisoAnalise[] = [];

    const tipo = this.classificarTipo(nota, avisos);

    nota.tipo = tipo;

    this.conferirDocumentos(nota, avisos);
    this.conferirValores(nota, avisos);

    const sugestao = this.montarSugestao(nota, avisos);

    const anexo = await this.guardarArquivo(arquivoValidado, avisos);

    return { arquivo: nomeArquivo, nota, sugestao, anexo, avisos };
  }

  /**
   * Guarda o PDF no bucket já na análise, antes de existir nota cadastrada —
   * se o usuário desistir do formulário, o arquivo fica pendente e a regra de
   * ciclo de vida do bucket limpa depois.
   *
   * Falha aqui não derruba a análise: o que o usuário veio buscar são os campos
   * lidos, e eles já estão prontos. O aviso diz que a nota ficará sem o PDF.
   */
  private async guardarArquivo(
    arquivo: ArquivoNotaFiscalDTO,
    avisos: AvisoAnalise[],
  ): Promise<AnexoAnalise | null> {
    if (!this.armazenamentoNotas.habilitado) return null;

    try {
      const guardado = await this.armazenamentoNotas.guardarPendente(arquivo);

      return {
        chave: guardado.chave,
        nome: guardado.nome,
        tamanho: guardado.tamanho,
      };
    } catch (error) {
      console.error(error);

      avisos.push({
        campo: "anexo",
        message:
          "Não foi possível guardar o PDF agora. A nota pode ser cadastrada do mesmo jeito, mas ficará sem o documento anexado.",
      });

      return null;
    }
  }

  /**
   * No DANFE o indicador "0 - ENTRADA / 1 - SAIDA" é do emitente, então ele não
   * serve para nós: uma compra chega marcada como saída do fornecedor. O que
   * vale é de que lado da nota está o CNPJ da empresa.
   */
  private classificarTipo(
    nota: NotaFiscalLida,
    avisos: AvisoAnalise[],
  ): "ENTRADA" | "SAIDA" | null {
    const cnpjEmpresa = empresaConfig.cnpj;

    if (!cnpjEmpresa) {
      avisos.push({
        campo: "tipo",
        message:
          "Defina EMPRESA_CNPJ no .env para a análise saber se a nota é de entrada ou de saída.",
      });

      return null;
    }

    if (nota.destinatario.cnpj === cnpjEmpresa) return "ENTRADA";
    if (nota.emitente.cnpj === cnpjEmpresa) return "SAIDA";

    avisos.push({
      campo: "tipo",
      message: `O CNPJ da empresa (${formatarCnpj(cnpjEmpresa)}) não aparece como emitente nem como destinatário desta nota.`,
    });

    return null;
  }

  private conferirDocumentos(
    nota: NotaFiscalLida,
    avisos: AvisoAnalise[],
  ): void {
    if (!nota.chaveAcesso) {
      avisos.push({
        campo: "chaveAcesso",
        message:
          "Chave de acesso não encontrada — número, série e CNPJ do emitente foram lidos do texto impresso.",
      });
    } else if (!chaveAcessoValida(nota.chaveAcesso)) {
      avisos.push({
        campo: "chaveAcesso",
        message:
          "A chave de acesso tem dígito verificador inválido. Confira se o PDF foi lido por inteiro.",
      });
    }

    for (const [papel, parte] of [
      ["emitente", nota.emitente],
      ["destinatario", nota.destinatario],
    ] as const) {
      if (!parte.cnpj) {
        avisos.push({
          campo: `${papel}.cnpj`,
          message: `CNPJ do ${papel} não encontrado no documento.`,
        });
        continue;
      }

      if (!cnpjValido(parte.cnpj)) {
        avisos.push({
          campo: `${papel}.cnpj`,
          message: `CNPJ do ${papel} (${formatarCnpj(parte.cnpj)}) tem dígito verificador inválido.`,
        });
      }
    }
  }

  private conferirValores(nota: NotaFiscalLida, avisos: AvisoAnalise[]): void {
    if (nota.itens.length === 0) {
      avisos.push({
        campo: "itens",
        message:
          "Nenhum item foi reconhecido na tabela de produtos — confira o layout do documento.",
      });
    }

    const somaItens = nota.itens.reduce(
      (total, item) => total + item.valorTotal,
      0,
    );

    if (
      nota.itens.length > 0 &&
      nota.valorTotalProdutos !== null &&
      Math.abs(somaItens - nota.valorTotalProdutos) > TOLERANCIA
    ) {
      avisos.push({
        campo: "itens",
        message: `A soma dos itens (${this.emReais(somaItens)}) não bate com o valor total dos produtos (${this.emReais(nota.valorTotalProdutos)}).`,
      });
    }

    if (nota.valorTotalProdutos !== null && nota.valorTotalNota !== null) {
      const esperado = nota.valorTotalProdutos + (nota.valorFrete ?? 0);

      if (Math.abs(esperado - nota.valorTotalNota) > TOLERANCIA) {
        avisos.push({
          campo: "valorTotalNota",
          message: `Produtos mais frete (${this.emReais(esperado)}) não fecham com o total da nota (${this.emReais(nota.valorTotalNota)}) — pode haver desconto, seguro ou ICMS ST.`,
        });
      }
    }

    const cfopsDivergentes = nota.itens
      .map((item) => item.cfop)
      .filter((cfop, indice, lista) => lista.indexOf(cfop) === indice)
      .filter((cfop) => !/^[1-6]/.test(cfop));

    if (cfopsDivergentes.length > 0) {
      avisos.push({
        campo: "itens.cfop",
        message: `CFOP fora do padrão nos itens: ${cfopsDivergentes.join(", ")}.`,
      });
    }
  }

  /**
   * A contraparte é quem está do outro lado da operação: o fornecedor numa
   * entrada, o cliente numa saída. O cadastro guarda os dois na coluna
   * FORNECEDOR.
   */
  private montarSugestao(
    nota: NotaFiscalLida,
    avisos: AvisoAnalise[],
  ): SugestaoCadastro | null {
    if (!nota.tipo) return null;

    const contraparte =
      nota.tipo === "ENTRADA" ? nota.emitente : nota.destinatario;

    const faltando: string[] = [];

    if (!nota.numero) faltando.push("número");
    if (!nota.serie) faltando.push("série");
    if (!contraparte.razaoSocial) faltando.push("nome da outra parte");
    if (!contraparte.cnpj) faltando.push("CNPJ da outra parte");
    if (nota.valorTotalNota === null) faltando.push("valor total");
    if (!nota.dataEmissao) faltando.push("data de emissão");

    if (faltando.length > 0) {
      avisos.push({
        campo: "sugestao",
        message: `Não dá para pré-preencher o cadastro: faltou ${faltando.join(", ")}.`,
      });

      return null;
    }

    return {
      numero: nota.numero!,
      serie: nota.serie!,
      tipo: nota.tipo,
      fornecedor: contraparte.razaoSocial!,
      cnpj: contraparte.cnpj!,
      valorTotal: nota.valorTotalNota!,
      dataEmissao: nota.dataEmissao!,
    };
  }

  private emReais(valor: number): string {
    return valor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
}
