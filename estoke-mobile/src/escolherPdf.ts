import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";

import type { ArquivoSelecionado } from "./api";

/**
 * Abre o seletor de arquivos e devolve o PDF escolhido, ou null se o usuário
 * desistir.
 *
 * São dois caminhos porque o envio precisa dos bytes do arquivo, e cada
 * plataforma entrega isso de um jeito:
 *
 * - no aparelho, quem lê o arquivo é o expo-file-system, e ele só abre o que
 *   o próprio seletor dele liberou — um arquivo escolhido por outro seletor é
 *   recusado com "Missing 'READ' permission";
 * - no navegador esse seletor não existe, e o expo-document-picker já devolve
 *   um File, que é um Blob e o envio aceita direto.
 */
export async function escolherPdf(): Promise<ArquivoSelecionado | null> {
  return Platform.OS === "web" ? noNavegador() : noAparelho();
}

async function noAparelho(): Promise<ArquivoSelecionado | null> {
  const escolha = await File.pickFileAsync({ mimeTypes: "application/pdf" });

  if (escolha.canceled) return null;

  const arquivo = escolha.result;
  const nome = arquivo.name;
  // o tipo vem vazio quando o sistema não sabe dizer qual é
  const tipo = arquivo.type || "application/pdf";

  // nome e tipo daqui viram o cabeçalho da parte no multipart, e é por ele
  // que a API reconhece o PDF — por isso não deixamos nenhum dos dois vazio.
  return {
    nome,
    tipo,
    conteudo: { name: nome, type: tipo, bytes: () => arquivo.bytes() },
  };
}

async function noNavegador(): Promise<ArquivoSelecionado | null> {
  const escolha = await DocumentPicker.getDocumentAsync({
    type: "application/pdf",
    multiple: false,
  });

  if (escolha.canceled) return null;

  const arquivo = escolha.assets?.[0];

  if (!arquivo) return null;

  if (!arquivo.file) {
    throw new Error("Não foi possível abrir o arquivo escolhido.");
  }

  return {
    nome: arquivo.name,
    tipo: arquivo.mimeType ?? "application/pdf",
    conteudo: arquivo.file,
  };
}
