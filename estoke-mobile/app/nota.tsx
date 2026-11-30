import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, type AnaliseNota } from "../src/api";
import { camposDaAnalise } from "../src/analiseNota";
import { escolherPdf } from "../src/escolherPdf";
import { Botao, Campo, Erro } from "../src/components/ui";
import { moeda } from "../src/format";
import { cores, espaco, raio } from "../src/theme";

function hoje(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function Nota() {
  const router = useRouter();
  const parametros = useLocalSearchParams<{ tipo?: string }>();

  const [tipo, setTipo] = useState<"ENTRADA" | "SAIDA">(
    parametros.tipo === "SAIDA" ? "SAIDA" : "ENTRADA",
  );
  const [numero, setNumero] = useState("");
  const [serie, setSerie] = useState("1");
  const [fornecedor, setFornecedor] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [valorTotal, setValorTotal] = useState("");
  const [dataEmissao, setDataEmissao] = useState(hoje());
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [lendo, setLendo] = useState(false);
  const [analise, setAnalise] = useState<AnaliseNota | null>(null);

  /**
   * Escolhe um DANFE em PDF, manda para a API e preenche o formulário com o
   * que foi lido. Nada é cadastrado aqui: quem confere e confirma é o usuário.
   */
  async function lerPdf() {
    setErro(null);
    setLendo(true);

    try {
      const arquivo = await escolherPdf();

      // desistiu de escolher: nada a fazer, nem erro a mostrar
      if (!arquivo) return;

      const resultado = await api.analisarNota(arquivo);

      setAnalise(resultado);
      preencherCom(resultado);
    } catch (problema) {
      setAnalise(null);
      setErro((problema as Error).message);
    } finally {
      setLendo(false);
    }
  }

  function preencherCom(resultado: AnaliseNota) {
    const campos = camposDaAnalise(resultado, {
      tipo,
      numero,
      serie,
      fornecedor,
      cnpj,
      valorTotal,
      dataEmissao,
    });

    setTipo(campos.tipo);
    setNumero(campos.numero);
    setSerie(campos.serie);
    setFornecedor(campos.fornecedor);
    setCnpj(campos.cnpj);
    setValorTotal(campos.valorTotal);
    setDataEmissao(campos.dataEmissao);
  }

  async function salvar() {
    const somenteDigitos = cnpj.replace(/\D/g, "");
    const valorNumero = Number(valorTotal.replace(",", "."));

    if (!numero.trim()) return setErro("Informe o número da nota.");
    if (!serie.trim()) return setErro("Informe a série da nota.");
    if (!fornecedor.trim()) return setErro("Informe o fornecedor.");
    if (somenteDigitos.length !== 14)
      return setErro("CNPJ precisa ter 14 dígitos.");
    if (!(valorNumero > 0)) return setErro("Valor total precisa ser maior que zero.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataEmissao))
      return setErro("Data de emissão deve estar no formato AAAA-MM-DD.");

    setErro(null);
    setEnviando(true);

    try {
      await api.criarNota({
        numero: numero.trim(),
        serie: serie.trim(),
        tipo,
        fornecedor: fornecedor.trim(),
        cnpj: somenteDigitos,
        valorTotal: valorNumero,
        dataEmissao,
        // veio de um PDF lido: a nota fica com o documento original anexado
        ...(analise?.anexo ? { arquivoChave: analise.anexo.chave } : {}),
      });

      router.back();
    } catch (problema) {
      setErro((problema as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  const itens = analise?.nota.itens ?? [];

  return (
    <ScrollView style={e.tela} contentContainerStyle={e.conteudo}>
      <View style={e.leitura}>
        <Text style={e.leituraTitulo}>Preencher pelo PDF</Text>
        <Text style={e.leituraTexto}>
          Escolha o DANFE em PDF e os campos abaixo são preenchidos com o que
          for lido. Confira tudo antes de cadastrar.
        </Text>
        <Botao
          titulo={analise ? "Ler outro PDF" : "Ler PDF da nota"}
          variante="contorno"
          aoTocar={lerPdf}
          carregando={lendo}
        />
      </View>

      {analise ? (
        <View style={e.resultado}>
          <Text style={e.resultadoArquivo} numberOfLines={1}>
            {analise.arquivo}
          </Text>

          {itens.length > 0 ? (
            <>
              <Text style={e.resultadoTitulo}>
                {itens.length} {itens.length === 1 ? "item lido" : "itens lidos"}
              </Text>
              {itens.map((item, indice) => (
                <View key={`${item.codigo}-${indice}`} style={e.item}>
                  <Text style={e.itemDescricao} numberOfLines={1}>
                    {item.descricao}
                  </Text>
                  <Text style={e.itemDetalhe}>
                    {item.quantidade} {item.unidade} · {moeda(item.valorTotal)}
                  </Text>
                </View>
              ))}
              <Text style={e.resultadoNota}>
                Os itens são só para conferência — o cadastro guarda os dados da
                nota.
              </Text>
            </>
          ) : null}

          {analise.avisos.map((aviso) => (
            <View key={aviso.campo} style={e.aviso}>
              <Text style={e.avisoTexto}>{aviso.message}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <Text style={e.rotulo}>TIPO</Text>
      <View style={e.tipos}>
        {(["ENTRADA", "SAIDA"] as const).map((opcao) => {
          const ativo = tipo === opcao;

          return (
            <Pressable
              key={opcao}
              onPress={() => setTipo(opcao)}
              style={[e.tipo, ativo && e.tipoAtivo]}
            >
              <Text style={[e.tipoTexto, ativo && e.tipoTextoAtivo]}>
                {opcao === "ENTRADA" ? "Entrada" : "Saída"}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={e.dupla}>
        <View style={{ flex: 2 }}>
          <Campo
            rotulo="Número"
            value={numero}
            onChangeText={setNumero}
            placeholder="000123"
            keyboardType="number-pad"
          />
        </View>
        <View style={{ flex: 1 }}>
          <Campo rotulo="Série" value={serie} onChangeText={setSerie} placeholder="1" />
        </View>
      </View>

      <Campo
        rotulo="Fornecedor"
        value={fornecedor}
        onChangeText={setFornecedor}
        placeholder="Distribuidora XPTO"
      />
      <Campo
        rotulo="CNPJ"
        value={cnpj}
        onChangeText={setCnpj}
        placeholder="apenas números"
        keyboardType="number-pad"
        maxLength={18}
      />
      <Campo
        rotulo="Valor total (R$)"
        value={valorTotal}
        onChangeText={setValorTotal}
        placeholder="0,00"
        keyboardType="decimal-pad"
      />
      <Campo
        rotulo="Data de emissão"
        value={dataEmissao}
        onChangeText={setDataEmissao}
        placeholder="AAAA-MM-DD"
      />

      <Erro texto={erro} />

      <Botao titulo="Cadastrar nota" aoTocar={salvar} carregando={enviando} />
    </ScrollView>
  );
}

const e = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.fundo },
  conteudo: { padding: espaco.lg },
  leitura: {
    backgroundColor: cores.primariaSuave,
    borderRadius: raio.md,
    padding: espaco.lg,
    marginBottom: espaco.lg,
  },
  leituraTitulo: {
    fontSize: 15,
    fontWeight: "700",
    color: cores.texto,
    marginBottom: espaco.xs,
  },
  leituraTexto: {
    fontSize: 13,
    color: cores.textoSuave,
    lineHeight: 18,
    marginBottom: espaco.md,
  },
  resultado: {
    backgroundColor: cores.cartao,
    borderRadius: raio.md,
    borderWidth: 1,
    borderColor: cores.borda,
    padding: espaco.lg,
    marginBottom: espaco.lg,
  },
  resultadoArquivo: {
    fontSize: 12,
    fontWeight: "600",
    color: cores.textoSuave,
    marginBottom: espaco.sm,
  },
  resultadoTitulo: {
    fontSize: 13,
    fontWeight: "700",
    color: cores.texto,
    marginBottom: espaco.sm,
  },
  item: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: espaco.sm,
    paddingVertical: espaco.xs,
    borderTopWidth: 1,
    borderTopColor: cores.borda,
  },
  itemDescricao: { flex: 1, fontSize: 12, color: cores.texto },
  itemDetalhe: { fontSize: 12, fontWeight: "600", color: cores.textoSuave },
  resultadoNota: {
    fontSize: 11,
    color: cores.textoSuave,
    marginTop: espaco.sm,
    fontStyle: "italic",
  },
  aviso: {
    backgroundColor: cores.ambarSuave,
    borderRadius: raio.sm,
    padding: espaco.md,
    marginTop: espaco.sm,
  },
  avisoTexto: { fontSize: 12, color: cores.ambar, lineHeight: 17 },
  rotulo: {
    fontSize: 12,
    fontWeight: "700",
    color: cores.textoSuave,
    marginBottom: espaco.sm,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  tipos: { flexDirection: "row", gap: espaco.sm, marginBottom: espaco.lg },
  tipo: {
    flex: 1,
    height: 44,
    borderRadius: raio.md,
    borderWidth: 1,
    borderColor: cores.borda,
    backgroundColor: cores.cartao,
    alignItems: "center",
    justifyContent: "center",
  },
  tipoAtivo: { backgroundColor: cores.primaria, borderColor: cores.primaria },
  tipoTexto: { fontSize: 14, fontWeight: "600", color: cores.textoSuave },
  tipoTextoAtivo: { color: "#FFF" },
  dupla: { flexDirection: "row", gap: espaco.md },
});
