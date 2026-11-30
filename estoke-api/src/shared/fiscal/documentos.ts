/**
 * Validação e leitura de documentos fiscais: CNPJ e chave de acesso da NF-e.
 * Sem dependência externa — tudo é dígito verificador módulo 11.
 */

export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

export function formatarCnpj(cnpj: string): string {
  const d = somenteDigitos(cnpj);

  if (d.length !== 14) return cnpj;

  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

/** Dígito verificador do CNPJ (módulo 11, pesos 2..9 da direita para a esquerda). */
export function cnpjValido(cnpj: string): boolean {
  const d = somenteDigitos(cnpj);

  if (d.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(d)) return false;

  const calcular = (base: string, pesos: number[]): number => {
    const soma = pesos.reduce(
      (total, peso, indice) => total + Number(base[indice]) * peso,
      0,
    );
    const resto = soma % 11;

    return resto < 2 ? 0 : 11 - resto;
  };

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const pesos2 = [6, ...pesos1];

  const digito1 = calcular(d.slice(0, 12), pesos1);
  const digito2 = calcular(d.slice(0, 13), pesos2);

  return Number(d[12]) === digito1 && Number(d[13]) === digito2;
}

/** Dígito verificador da chave de acesso (módulo 11, pesos cíclicos 2..9). */
export function chaveAcessoValida(chave: string): boolean {
  const d = somenteDigitos(chave);

  if (d.length !== 44) return false;

  const pesos = [2, 3, 4, 5, 6, 7, 8, 9];

  let soma = 0;

  for (let i = 0; i < 43; i++) {
    const digito = Number(d[42 - i]);
    soma += digito * pesos[i % 8]!;
  }

  const resto = soma % 11;
  const esperado = resto === 0 || resto === 1 ? 0 : 11 - resto;

  return Number(d[43]) === esperado;
}

export type DadosDaChave = {
  uf: string;
  anoMes: string;
  cnpjEmitente: string;
  modelo: string;
  serie: string;
  numero: string;
  /** AAAA-MM deduzido da chave — o dia não está codificado nela. */
  competencia: string;
};

/**
 * A chave de acesso carrega, em posição fixa, vários campos da nota:
 * cUF(2) AAMM(4) CNPJ(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) cDV(1).
 * É a fonte mais confiável do documento — não depende do layout impresso.
 */
export function lerChaveAcesso(chave: string): DadosDaChave | null {
  const d = somenteDigitos(chave);

  if (d.length !== 44) return null;

  const anoMes = d.slice(2, 6);
  const ano = Number(anoMes.slice(0, 2));
  const mes = anoMes.slice(2, 4);

  return {
    uf: d.slice(0, 2),
    anoMes,
    cnpjEmitente: d.slice(6, 20),
    modelo: d.slice(20, 22),
    serie: d.slice(22, 25),
    numero: d.slice(25, 34),
    competencia: `20${String(ano).padStart(2, "0")}-${mes}`,
  };
}

/** "13.778,60" -> 13778.6 | "1.234" -> 1234 | vazio ou inválido -> null */
export function numeroBrasileiro(texto: string | undefined): number | null {
  if (!texto) return null;

  const limpo = texto.trim().replace(/\./g, "").replace(",", ".");

  if (!/^-?\d+(\.\d+)?$/.test(limpo)) return null;

  const numero = Number(limpo);

  return Number.isFinite(numero) ? numero : null;
}

/** "18/11/2026" -> "2026-11-18" (formato que o schema da nota espera) */
export function dataBrasileiraParaIso(texto: string | undefined): string | null {
  if (!texto) return null;

  const partes = texto.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (!partes) return null;

  const [, dia, mes, ano] = partes;

  return `${ano}-${mes}-${dia}`;
}
