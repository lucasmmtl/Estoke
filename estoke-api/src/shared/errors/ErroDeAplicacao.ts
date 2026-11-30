/**
 * Erro previsto, de algo que o usuário pode corrigir — um PDF ilegível, um
 * arquivo grande demais. Vira resposta com a mensagem original e o status
 * informado; o que não for ErroDeAplicacao continua caindo no 500 genérico,
 * sem vazar detalhe interno.
 */
export class ErroDeAplicacao extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ErroDeAplicacao";
    this.status = status;
  }
}
