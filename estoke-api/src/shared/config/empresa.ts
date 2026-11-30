import { cnpjValido, somenteDigitos } from "../fiscal/documentos.js";

/**
 * CNPJ da empresa que usa o sistema.
 *
 * É o que decide se uma nota é ENTRADA ou SAIDA: no DANFE o indicador
 * "0 - ENTRADA / 1 - SAIDA" é do ponto de vista de quem emitiu, não do nosso.
 * Se o nosso CNPJ está no destinatário, a mercadoria entrou; se está no
 * emitente, saiu.
 *
 * Sem a variável configurada a API continua subindo — só a análise automática
 * fica sem classificar o tipo, e avisa isso na resposta.
 */
function carregarCnpjEmpresa(): string | null {
  const bruto = process.env.EMPRESA_CNPJ;

  if (!bruto?.trim()) return null;

  const cnpj = somenteDigitos(bruto);

  if (cnpj.length !== 14) {
    throw new Error(
      "EMPRESA_CNPJ precisa ter 14 dígitos (com ou sem pontuação).",
    );
  }

  if (!cnpjValido(cnpj)) {
    throw new Error("EMPRESA_CNPJ tem dígito verificador inválido.");
  }

  return cnpj;
}

export const empresaConfig = {
  cnpj: carregarCnpjEmpresa(),
  razaoSocial: process.env.EMPRESA_RAZAO_SOCIAL?.trim() || null,
};
