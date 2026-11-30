/** O arquivo recém-chegado, antes de ir para o bucket. */
export type ArquivoParaGuardar = {
  nomeArquivo: string;
  tipoConteudo: string;
  conteudo: Buffer;
};

/** O que o bucket devolve sobre um arquivo já guardado. */
export type ArquivoGuardado = {
  /** Identifica o objeto no bucket. É isso que o banco guarda. */
  chave: string;
  nome: string;
  tamanho: number;
  /** SHA-256 do conteúdo, para conferir integridade e detectar reenvio. */
  hash: string;
};

/** Para onde o PDF vai quando a nota é efetivamente cadastrada. */
export type DestinoNotaFiscal = {
  cnpj: string;
  numero: string;
  serie: string;
  dataEmissao: string;
};

/**
 * Guarda o PDF da nota fiscal.
 *
 * O arquivo chega na análise, quando ainda não se sabe se a nota vai ser
 * cadastrada — por isso ele entra como *pendente* e só vira definitivo no
 * cadastro. O que fica pendente e não é usado é lixo previsto: a regra de
 * ciclo de vida do bucket limpa sozinha.
 */
export interface IArmazenamentoNotas {
  /** Falso quando o bucket não está configurado — o resto da API segue viva. */
  readonly habilitado: boolean;

  guardarPendente(arquivo: ArquivoParaGuardar): Promise<ArquivoGuardado>;

  /** Promove o pendente a definitivo e devolve os dados do objeto final. */
  efetivar(
    chavePendente: string,
    destino: DestinoNotaFiscal,
  ): Promise<ArquivoGuardado>;

  /** URL assinada de vida curta — é o que o app abre. */
  linkTemporario(chave: string): Promise<{ url: string; expiraEm: Date }>;

  remover(chave: string): Promise<void>;
}
