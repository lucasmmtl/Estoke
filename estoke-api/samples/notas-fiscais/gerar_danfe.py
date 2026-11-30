# -*- coding: utf-8 -*-
"""
Gera DANFEs (Documento Auxiliar da Nota Fiscal Eletronica) ficticios em PDF,
com texto extraivel, para desenvolver e testar a leitura automatica de notas.

Empresas, CNPJs, enderecos, produtos e valores sao INVENTADOS. Nenhum documento
aqui tem valor fiscal nem corresponde a empresa real.

Uso:
    pip install reportlab
    python gerar_danfe.py entrada            # compra de fornecedor
    python gerar_danfe.py saida              # venda para cliente
    python gerar_danfe.py todos              # os dois
    python gerar_danfe.py entrada outro.pdf  # nome de arquivo proprio
"""
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.graphics.barcode import code128


# --------------------------------------------------------------------------
# Helpers de CNPJ e chave de acesso
# --------------------------------------------------------------------------
def dv_cnpj(base12: str) -> str:
    def digito(nums, pesos):
        s = sum(int(n) * p for n, p in zip(nums, pesos))
        r = s % 11
        return "0" if r < 2 else str(11 - r)
    p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    p2 = [6] + p1
    d1 = digito(base12, p1)
    d2 = digito(base12 + d1, p2)
    return d1 + d2


def cnpj_completo(base12: str) -> str:
    return base12 + dv_cnpj(base12)


def formata_cnpj(cnpj14: str) -> str:
    if not cnpj14:
        return ""
    return f"{cnpj14[:2]}.{cnpj14[2:5]}.{cnpj14[5:8]}/{cnpj14[8:12]}-{cnpj14[12:]}"


def dv_chave(chave43: str) -> str:
    pesos = [2, 3, 4, 5, 6, 7, 8, 9]
    soma = 0
    for i, c in enumerate(reversed(chave43)):
        soma += int(c) * pesos[i % 8]
    r = soma % 11
    return "0" if r in (0, 1) else str(11 - r)


def monta_chave(cnpj_emitente: str, serie: str, numero: str, codigo: str) -> str:
    # cUF(2) AAMM(4) CNPJ(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) + DV(1)
    base = "41" + "2611" + cnpj_emitente + "55" + serie + numero + "1" + codigo
    return base + dv_chave(base)


def formata_chave(chave: str) -> str:
    return " ".join(chave[i:i + 4] for i in range(0, 44, 4))


def moeda(v: float) -> str:
    return f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


# --------------------------------------------------------------------------
# Empresas ficticias
# --------------------------------------------------------------------------
# A empresa que usa o Estoke. O que define ENTRADA ou SAIDA e onde o CNPJ dela
# aparece na nota: no destinatario (entrada) ou no emitente (saida).
EMPRESA = {
    "razao": "ESTOKE COMERCIO DE PECAS E ACESSORIOS LTDA",
    "fantasia": "ESTOKE PECAS",
    "cnpj": cnpj_completo("445556660001"),
    "ie": "907.654.321.330",
    "endereco": "AVENIDA DO COMERCIO, 742",
    "bairro": "CENTRO",
    "cep": "80010-130",
    "municipio": "CURITIBA",
    "uf": "PR",
    "fone": "(41) 3222-1100",
}

FORNECEDOR = {
    "razao": "PEDAL FORTE DISTRIBUIDORA DE PECAS LTDA",
    "fantasia": "PEDAL FORTE DISTRIBUIDORA",
    "cnpj": cnpj_completo("112223330001"),
    "ie": "123.456.789.110",
    "endereco": "RUA DAS BICICLETAS, 1500 - GALPAO 3",
    "bairro": "DISTRITO INDUSTRIAL",
    "cep": "81170-000",
    "municipio": "CURITIBA",
    "uf": "PR",
    "fone": "(41) 3000-0000",
}

CLIENTE = {
    "razao": "OFICINA DUAS RODAS REPARACOES LTDA",
    "fantasia": "OFICINA DUAS RODAS",
    "cnpj": cnpj_completo("223334440001"),
    "ie": "556.677.889.110",
    "endereco": "RUA DOS MECANICOS, 318",
    "bairro": "VILA NOVA",
    "cep": "82530-200",
    "municipio": "COLOMBO",
    "uf": "PR",
    "fone": "(41) 3555-7788",
}

TRANSPORTADORA = {
    "razao": "TRANSPORTES RODA LIVRE LTDA",
    "cnpj": cnpj_completo("778889990001"),
    "ie": "445.667.889.220",
    "endereco": "RODOVIA BR-116, KM 112 - PATIO 2",
    "municipio": "SAO JOSE DOS PINHAIS",
    "uf": "PR",
    "frete_por_conta": "0 - EMITENTE",
    "placa": "ABC1D23",
    "qtd": "8",
    "especie": "CAIXA",
    "marca": "PEDAL FORTE",
    "numeracao": "0001/0008",
    "peso_bruto": "182,500",
    "peso_liquido": "176,300",
}

SEM_TRANSPORTE = {
    "razao": "",
    "cnpj": "",
    "ie": "",
    "endereco": "",
    "municipio": "",
    "uf": "",
    "frete_por_conta": "9 - SEM FRETE",
    "placa": "",
    "qtd": "2",
    "especie": "VOLUME",
    "marca": "",
    "numeracao": "",
    "peso_bruto": "14,800",
    "peso_liquido": "14,100",
}

ALIQ_ICMS = 18.0

# --------------------------------------------------------------------------
# Cenarios
# itens: codigo, descricao, NCM, CST, CFOP, unidade, quantidade, valor unitario
# --------------------------------------------------------------------------
CENARIOS = {
    "entrada": {
        "arquivo": "nf-entrada-12345.pdf",
        "emitente": FORNECEDOR,
        "destinatario": EMPRESA,
        "numero": "000012345",
        "serie": "001",
        "codigo_nf": "80042317",
        "data_emissao": "18/11/2026",
        "data_saida": "18/11/2026",
        "hora_saida": "15:42:00",
        "natureza": "VENDA DE MERCADORIA ADQUIRIDA OU RECEBIDA DE TERCEIROS",
        "protocolo": "141260000123456",
        "data_protocolo": "18/11/2026 15:44:31",
        "transporte": TRANSPORTADORA,
        "frete": 350.00,
        "itens": [
            ("7891001", "PNEU MTB 29X2.10 BORRACHA PRETA KEVLAR", "40115000", "000", "5102", "UN", 24, 189.90),
            ("7891002", "CAMARA DE AR ARO 29 BICO PRESTA 48MM", "40131000", "000", "5102", "UN", 48, 24.50),
            ("7891003", "CORRENTE 11V 116 ELOS COM ELO RAPIDO", "73151100", "000", "5102", "UN", 12, 149.00),
            ("7892010", "PASTILHA DE FREIO MOTO 150CC - PAR", "87141000", "000", "5102", "PC", 30, 59.90),
            ("7892011", "OLEO LUBRIFICANTE DE CORRENTE 100ML", "27101932", "000", "5102", "UN", 60, 32.00),
            ("7892012", "KIT RELACAO MOTO 125CC - COROA/PINHAO/CORRENTE", "87141000", "000", "5102", "KIT", 10, 219.00),
        ],
        "observacoes": [
            "PEDIDO DE COMPRA N. 4521 - CONDICAO DE PAGAMENTO: 28/42/56 DIAS.",
            "DUPLICATA 001 R$ {parcela} VENC. 16/12/2026.",
            "DUPLICATA 002 R$ {parcela} VENC. 30/12/2026.",
            "DUPLICATA 003 R$ {parcela} VENC. 13/01/2027.",
            "VALOR APROXIMADO DOS TRIBUTOS: R$ {tributos} (21,63%) - FONTE IBPT, LEI 12.741/2012.",
            "MERCADORIA DESTINADA A REVENDA. DOCUMENTO FICTICIO GERADO PARA TESTES DO SISTEMA ESTOKE.",
        ],
        "parcelas": 3,
    },
    "saida": {
        "arquivo": "nf-saida-00088.pdf",
        "emitente": EMPRESA,
        "destinatario": CLIENTE,
        "numero": "000000088",
        "serie": "001",
        "codigo_nf": "55910284",
        "data_emissao": "20/11/2026",
        "data_saida": "20/11/2026",
        "hora_saida": "11:05:00",
        "natureza": "VENDA DE MERCADORIA ADQUIRIDA OU RECEBIDA DE TERCEIROS",
        "protocolo": "141260000987654",
        "data_protocolo": "20/11/2026 11:06:52",
        "transporte": SEM_TRANSPORTE,
        "frete": 0.00,
        "itens": [
            ("7891001", "PNEU MTB 29X2.10 BORRACHA PRETA KEVLAR", "40115000", "000", "5102", "UN", 6, 289.90),
            ("7891002", "CAMARA DE AR ARO 29 BICO PRESTA 48MM", "40131000", "000", "5102", "UN", 12, 39.90),
            ("7892010", "PASTILHA DE FREIO MOTO 150CC - PAR", "87141000", "000", "5102", "PC", 8, 94.90),
            ("7892012", "KIT RELACAO MOTO 125CC - COROA/PINHAO/CORRENTE", "87141000", "000", "5102", "KIT", 3, 329.00),
        ],
        "observacoes": [
            "PEDIDO DE VENDA N. 1077 - RETIRADA NO BALCAO PELO PROPRIO CLIENTE.",
            "PAGAMENTO: PIX A VISTA EM {data_emissao}.",
            "VALOR APROXIMADO DOS TRIBUTOS: R$ {tributos} (21,63%) - FONTE IBPT, LEI 12.741/2012.",
            "GARANTIA DE 90 DIAS CONTRA DEFEITO DE FABRICACAO.",
            "DOCUMENTO FICTICIO GERADO PARA TESTES DO SISTEMA ESTOKE.",
        ],
        "parcelas": 0,
    },
}


# --------------------------------------------------------------------------
# Desenho do DANFE
# --------------------------------------------------------------------------
def gerar(cenario: dict, saida: str) -> dict:
    emitente = cenario["emitente"]
    destinatario = cenario["destinatario"]
    transporte = cenario["transporte"]
    itens = cenario["itens"]

    total_produtos = sum(q * v for *_, q, v in itens)
    valor_frete = cenario["frete"]
    valor_icms = round(total_produtos * ALIQ_ICMS / 100, 2)
    valor_total_nota = total_produtos + valor_frete
    tributos_aprox = round(valor_total_nota * 0.2163, 2)
    chave = monta_chave(emitente["cnpj"], cenario["serie"], cenario["numero"], cenario["codigo_nf"])

    LARGURA, ALTURA = A4
    M = 12
    X0, X1 = M, LARGURA - M
    W = X1 - X0

    c = canvas.Canvas(saida, pagesize=A4)
    c.setTitle(f"DANFE NF-e {cenario['numero']} serie {cenario['serie']}")
    c.setAuthor(emitente["razao"])
    c.setSubject("Documento Auxiliar da Nota Fiscal Eletronica (ficticio)")

    def box(x, y, w, h):
        c.setLineWidth(0.5)
        c.rect(x, y, w, h)

    def rotulo(x, y, texto, size=4.6):
        c.setFont("Helvetica", size)
        c.drawString(x + 2, y - 5.2, texto)

    def campo(x, y, w, h, label, conteudo, align="left", size=7):
        box(x, y - h, w, h)
        rotulo(x, y, label)
        c.setFont("Helvetica-Bold", size)
        base_y = y - h + 4
        if align == "right":
            c.drawRightString(x + w - 2, base_y, conteudo)
        elif align == "center":
            c.drawCentredString(x + w / 2, base_y, conteudo)
        else:
            c.drawString(x + 2, base_y, conteudo)

    def titulo_secao(y, texto):
        c.setFont("Helvetica-Bold", 6)
        c.drawString(X0 + 1, y - 6, texto)
        return y - 8

    y = ALTURA - M

    # ---------------- canhoto ----------------
    h_canhoto = 34
    box(X0, y - h_canhoto, W - 70, h_canhoto)
    c.setFont("Helvetica", 5.2)
    c.drawString(X0 + 3, y - 8,
                 "RECEBEMOS DE " + emitente["razao"] +
                 " OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO")
    c.line(X0, y - 13, X0 + W - 70, y - 13)
    c.line(X0 + 120, y - 13, X0 + 120, y - h_canhoto)
    rotulo(X0, y - 13, "DATA DE RECEBIMENTO")
    rotulo(X0 + 120, y - 13, "IDENTIFICACAO E ASSINATURA DO RECEBEDOR")
    box(X1 - 68, y - h_canhoto, 68, h_canhoto)
    c.setFont("Helvetica-Bold", 8)
    c.drawCentredString(X1 - 34, y - 11, "NF-e")
    c.setFont("Helvetica-Bold", 7)
    c.drawCentredString(X1 - 34, y - 21, "N.o " + cenario["numero"])
    c.drawCentredString(X1 - 34, y - 30, "SERIE " + cenario["serie"])
    y -= h_canhoto + 4

    c.setDash(2, 2)
    c.setLineWidth(0.4)
    c.line(X0, y, X1, y)
    c.setDash()
    y -= 6

    # ---------------- cabecalho ----------------
    h_cab = 92
    col_emit, col_danfe = 190, 120
    col_chave = W - col_emit - col_danfe

    box(X0, y - h_cab, col_emit, h_cab)
    rotulo(X0, y, "IDENTIFICACAO DO EMITENTE")
    c.setFont("Helvetica-Bold", 8.5)
    c.drawCentredString(X0 + col_emit / 2, y - 24, emitente["fantasia"])
    c.setFont("Helvetica", 6)
    yy = y - 38
    for linha in [emitente["razao"],
                  emitente["endereco"],
                  emitente["bairro"] + " - CEP " + emitente["cep"],
                  emitente["municipio"] + " - " + emitente["uf"],
                  "FONE: " + emitente["fone"]]:
        c.drawCentredString(X0 + col_emit / 2, yy, linha)
        yy -= 8

    x_danfe = X0 + col_emit
    box(x_danfe, y - h_cab, col_danfe, h_cab)
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(x_danfe + col_danfe / 2, y - 14, "DANFE")
    c.setFont("Helvetica", 5.2)
    c.drawCentredString(x_danfe + col_danfe / 2, y - 22, "Documento Auxiliar da")
    c.drawCentredString(x_danfe + col_danfe / 2, y - 29, "Nota Fiscal Eletronica")
    c.setFont("Helvetica", 5.6)
    c.drawString(x_danfe + 6, y - 42, "0 - ENTRADA")
    c.drawString(x_danfe + 6, y - 51, "1 - SAIDA")
    c.rect(x_danfe + col_danfe - 26, y - 54, 16, 16)
    c.setFont("Helvetica-Bold", 9)
    # o indicador do DANFE e sempre do ponto de vista do EMITENTE:
    # em ambos os cenarios a nota e uma saida de quem emitiu.
    c.drawCentredString(x_danfe + col_danfe - 18, y - 50, "1")
    c.setFont("Helvetica-Bold", 8)
    c.drawCentredString(x_danfe + col_danfe / 2, y - 67, "N.o " + cenario["numero"])
    c.drawCentredString(x_danfe + col_danfe / 2, y - 77, "SERIE " + cenario["serie"])
    c.setFont("Helvetica", 6)
    c.drawCentredString(x_danfe + col_danfe / 2, y - 86, "FOLHA 1/1")

    x_chave = x_danfe + col_danfe
    box(x_chave, y - h_cab, col_chave, h_cab)
    bc = code128.Code128(chave, barHeight=30, barWidth=0.52, humanReadable=False)
    escala = min(1.0, (col_chave - 14) / bc.width)
    c.saveState()
    c.translate(x_chave + (col_chave - bc.width * escala) / 2, y - 40)
    c.scale(escala, 1)
    bc.drawOn(c, 0, 0)
    c.restoreState()
    box(x_chave, y - h_cab, col_chave, 30)
    rotulo(x_chave, y - h_cab + 30, "CHAVE DE ACESSO")
    c.setFont("Helvetica-Bold", 6.6)
    c.drawCentredString(x_chave + col_chave / 2, y - h_cab + 11, formata_chave(chave))
    c.setFont("Helvetica", 5.4)
    c.drawCentredString(x_chave + col_chave / 2, y - h_cab + 4,
                        "Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal")
    y -= h_cab

    h = 20
    campo(X0, y, W - 190, h, "NATUREZA DA OPERACAO", cenario["natureza"], size=6.5)
    campo(X0 + W - 190, y, 190, h, "PROTOCOLO DE AUTORIZACAO DE USO",
          cenario["protocolo"] + " - " + cenario["data_protocolo"], size=6.5)
    y -= h

    w3 = W / 3
    campo(X0, y, w3, h, "INSCRICAO ESTADUAL", emitente["ie"])
    campo(X0 + w3, y, w3, h, "INSC. ESTADUAL DO SUBST. TRIBUTARIO", "")
    campo(X0 + 2 * w3, y, W - 2 * w3, h, "CNPJ", formata_cnpj(emitente["cnpj"]))
    y -= h + 2

    # ---------------- destinatario ----------------
    y = titulo_secao(y, "DESTINATARIO / REMETENTE")
    campo(X0, y, W - 200, h, "NOME / RAZAO SOCIAL", destinatario["razao"], size=6.5)
    campo(X0 + W - 200, y, 110, h, "CNPJ / CPF", formata_cnpj(destinatario["cnpj"]))
    campo(X0 + W - 90, y, 90, h, "DATA DA EMISSAO", cenario["data_emissao"], align="center")
    y -= h
    campo(X0, y, W - 290, h, "ENDERECO", destinatario["endereco"], size=6.5)
    campo(X0 + W - 290, y, 110, h, "BAIRRO / DISTRITO", destinatario["bairro"], size=6.5)
    campo(X0 + W - 180, y, 90, h, "CEP", destinatario["cep"], align="center")
    campo(X0 + W - 90, y, 90, h, "DATA DA SAIDA/ENTRADA", cenario["data_saida"], align="center")
    y -= h
    campo(X0, y, W - 330, h, "MUNICIPIO", destinatario["municipio"], size=6.5)
    campo(X0 + W - 330, y, 90, h, "FONE / FAX", destinatario["fone"], align="center")
    campo(X0 + W - 240, y, 30, h, "UF", destinatario["uf"], align="center")
    campo(X0 + W - 210, y, 120, h, "INSCRICAO ESTADUAL", destinatario["ie"], align="center")
    campo(X0 + W - 90, y, 90, h, "HORA DA SAIDA", cenario["hora_saida"], align="center")
    y -= h + 2

    # ---------------- calculo do imposto ----------------
    y = titulo_secao(y, "CALCULO DO IMPOSTO")
    w5 = W / 5
    campo(X0 + 0 * w5, y, w5, h, "BASE DE CALCULO DO ICMS", moeda(total_produtos), align="right")
    campo(X0 + 1 * w5, y, w5, h, "VALOR DO ICMS", moeda(valor_icms), align="right")
    campo(X0 + 2 * w5, y, w5, h, "BASE DE CALCULO DO ICMS ST", moeda(0), align="right")
    campo(X0 + 3 * w5, y, w5, h, "VALOR DO ICMS ST", moeda(0), align="right")
    campo(X0 + 4 * w5, y, W - 4 * w5, h, "VALOR TOTAL DOS PRODUTOS", moeda(total_produtos), align="right")
    y -= h
    campo(X0 + 0 * w5, y, w5, h, "VALOR DO FRETE", moeda(valor_frete), align="right")
    campo(X0 + 1 * w5, y, w5, h, "VALOR DO SEGURO", moeda(0), align="right")
    campo(X0 + 2 * w5, y, w5, h, "DESCONTO", moeda(0), align="right")
    campo(X0 + 3 * w5, y, w5, h, "OUTRAS DESPESAS ACESSORIAS", moeda(0), align="right")
    campo(X0 + 4 * w5, y, W - 4 * w5, h, "VALOR TOTAL DA NOTA", moeda(valor_total_nota), align="right", size=8)
    y -= h + 2

    # ---------------- transportador ----------------
    y = titulo_secao(y, "TRANSPORTADOR / VOLUMES TRANSPORTADOS")
    campo(X0, y, W - 330, h, "RAZAO SOCIAL", transporte["razao"], size=6.5)
    campo(X0 + W - 330, y, 100, h, "FRETE POR CONTA", transporte["frete_por_conta"], align="center", size=6.5)
    campo(X0 + W - 230, y, 60, h, "CODIGO ANTT", "", align="center")
    campo(X0 + W - 170, y, 70, h, "PLACA DO VEICULO", transporte["placa"], align="center")
    campo(X0 + W - 100, y, 30, h, "UF", transporte["uf"], align="center")
    campo(X0 + W - 70, y, 70, h, "CNPJ / CPF", formata_cnpj(transporte["cnpj"]), align="center", size=5.6)
    y -= h
    campo(X0, y, W - 300, h, "ENDERECO", transporte["endereco"], size=6.5)
    campo(X0 + W - 300, y, 140, h, "MUNICIPIO", transporte["municipio"], size=6.5)
    campo(X0 + W - 160, y, 30, h, "UF", transporte["uf"], align="center")
    campo(X0 + W - 130, y, 130, h, "INSCRICAO ESTADUAL", transporte["ie"], align="center")
    y -= h
    w6 = W / 6
    campo(X0 + 0 * w6, y, w6, h, "QUANTIDADE", transporte["qtd"], align="center")
    campo(X0 + 1 * w6, y, w6, h, "ESPECIE", transporte["especie"], align="center")
    campo(X0 + 2 * w6, y, w6, h, "MARCA", transporte["marca"], align="center")
    campo(X0 + 3 * w6, y, w6, h, "NUMERACAO", transporte["numeracao"], align="center")
    campo(X0 + 4 * w6, y, w6, h, "PESO BRUTO (KG)", transporte["peso_bruto"], align="right")
    campo(X0 + 5 * w6, y, W - 5 * w6, h, "PESO LIQUIDO (KG)", transporte["peso_liquido"], align="right")
    y -= h + 2

    # ---------------- itens ----------------
    y = titulo_secao(y, "DADOS DO PRODUTO / SERVICO")
    colunas = [
        ("CODIGO", 46, "left"),
        ("DESCRICAO DO PRODUTO / SERVICO", 176, "left"),
        ("NCM/SH", 42, "center"),
        ("CST", 24, "center"),
        ("CFOP", 28, "center"),
        ("UN", 22, "center"),
        ("QUANT", 34, "right"),
        ("VLR UNIT", 46, "right"),
        ("VLR TOTAL", 50, "right"),
        ("BC ICMS", 46, "right"),
        ("VLR ICMS", 44, "right"),
        ("ALIQ", 23, "center"),
    ]
    ajuste = W / sum(cw for _, cw, _ in colunas)
    colunas = [(nome, cw * ajuste, al) for nome, cw, al in colunas]

    h_head = 14
    c.setLineWidth(0.5)
    c.rect(X0, y - h_head, W, h_head)
    c.setFont("Helvetica", 4.8)
    x = X0
    for nome, cw, _ in colunas:
        if x > X0:
            c.line(x, y - h_head, x, y)
        c.drawCentredString(x + cw / 2, y - 9, nome)
        x += cw
    y -= h_head

    h_linha = 12
    for codigo, desc, ncm, cst, cfop, un, qtd, unit in itens:
        total_item = qtd * unit
        icms_item = round(total_item * ALIQ_ICMS / 100, 2)
        celulas = [codigo, desc, ncm, cst, cfop, un, f"{qtd}", moeda(unit),
                   moeda(total_item), moeda(total_item), moeda(icms_item), f"{ALIQ_ICMS:.0f}"]
        c.rect(X0, y - h_linha, W, h_linha)
        x = X0
        for (nome, cw, al), texto in zip(colunas, celulas):
            if x > X0:
                c.line(x, y - h_linha, x, y)
            c.setFont("Helvetica", 5.8)
            if al == "right":
                c.drawRightString(x + cw - 2, y - 8.5, texto)
            elif al == "center":
                c.drawCentredString(x + cw / 2, y - 8.5, texto)
            else:
                c.drawString(x + 2, y - 8.5, texto)
            x += cw
        y -= h_linha

    y -= 2

    # ---------------- ISSQN ----------------
    y = titulo_secao(y, "CALCULO DO ISSQN")
    w4 = W / 4
    campo(X0 + 0 * w4, y, w4, h, "INSCRICAO MUNICIPAL", "")
    campo(X0 + 1 * w4, y, w4, h, "VALOR TOTAL DOS SERVICOS", moeda(0), align="right")
    campo(X0 + 2 * w4, y, w4, h, "BASE DE CALCULO DO ISSQN", moeda(0), align="right")
    campo(X0 + 3 * w4, y, W - 3 * w4, h, "VALOR DO ISSQN", moeda(0), align="right")
    y -= h + 2

    # ---------------- dados adicionais ----------------
    y = titulo_secao(y, "DADOS ADICIONAIS")
    h_add = 74
    box(X0, y - h_add, W - 170, h_add)
    rotulo(X0, y, "INFORMACOES COMPLEMENTARES")
    c.setFont("Helvetica", 6)
    parcelas = cenario["parcelas"]
    contexto = {
        "parcela": moeda(valor_total_nota / parcelas) if parcelas else "",
        "tributos": moeda(tributos_aprox),
        "data_emissao": cenario["data_emissao"],
    }
    yy = y - 14
    for obs in cenario["observacoes"]:
        c.drawString(X0 + 3, yy, obs.format(**contexto))
        yy -= 9
    box(X0 + W - 170, y - h_add, 170, h_add)
    rotulo(X0 + W - 170, y, "RESERVADO AO FISCO")
    y -= h_add

    c.setFont("Helvetica", 5)
    c.drawCentredString(LARGURA / 2, M - 2,
                        "DANFE FICTICIO - DADOS SIMULADOS PARA DESENVOLVIMENTO - NAO POSSUI VALOR FISCAL")

    c.showPage()
    c.save()

    return {
        "arquivo": saida,
        "chave": chave,
        "total_produtos": total_produtos,
        "valor_total": valor_total_nota,
        "emitente": emitente["razao"],
        "destinatario": destinatario["razao"],
    }


def main():
    alvo = sys.argv[1].lower() if len(sys.argv) > 1 else "todos"
    nomes = list(CENARIOS) if alvo == "todos" else [alvo]

    if any(n not in CENARIOS for n in nomes):
        print("Cenario invalido. Use: entrada, saida ou todos.")
        sys.exit(1)

    for nome in nomes:
        cenario = CENARIOS[nome]
        arquivo = sys.argv[2] if len(sys.argv) > 2 and alvo != "todos" else cenario["arquivo"]
        r = gerar(cenario, arquivo)
        tipo_estoke = "ENTRADA" if cenario["destinatario"] is EMPRESA else "SAIDA"
        print(f"[{nome}] {r['arquivo']}")
        print(f"   emitente     : {r['emitente']}")
        print(f"   destinatario : {r['destinatario']}")
        print(f"   tipo no Estoke: {tipo_estoke}")
        print(f"   chave        : {r['chave']}")
        print(f"   valor total  : R$ {moeda(r['valor_total'])}")


if __name__ == "__main__":
    main()
