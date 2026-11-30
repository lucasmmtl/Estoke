# Notas fiscais de amostra

Documentos **fictícios**, sem valor fiscal, usados para desenvolver e testar a
leitura automática de NF no Estokê. Empresas, CNPJs, endereços, produtos e
valores são inventados e não correspondem a nenhuma empresa real.

## Arquivos

| Arquivo | Operação | Conteúdo |
|---|---|---|
| `nf-entrada-12345.pdf` | Compra — **entrada** no estoque | 6 itens, com transportadora e frete |
| `nf-saida-00088.pdf` | Venda — **saída** do estoque | 4 itens, retirada no balcão, sem frete |
| `gerar_danfe.py` | — | Gera os PDFs (precisa de `reportlab`) |

```bash
pip install reportlab
python gerar_danfe.py todos      # gera os dois
python gerar_danfe.py entrada
python gerar_danfe.py saida
```

Para criar variações (outro fornecedor, outros produtos, outros valores), edite
o dicionário `CENARIOS` no topo do script.

## As empresas fictícias

| Papel | Razão social | CNPJ |
|---|---|---|
| A empresa que usa o Estokê | ESTOKE COMERCIO DE PECAS E ACESSORIOS LTDA | 44.555.666/0001-81 |
| Fornecedor | PEDAL FORTE DISTRIBUIDORA DE PECAS LTDA | 11.222.333/0001-81 |
| Cliente | OFICINA DUAS RODAS REPARACOES LTDA | 22.333.444/0001-81 |
| Transportadora | TRANSPORTES RODA LIVRE LTDA | 77.888.999/0001-81 |

Os CNPJs e as chaves de acesso têm **dígito verificador válido** (módulo 11),
então servem para testar a validação do parser.

## As duas notas

| Campo | Entrada | Saída |
|---|---|---|
| Número / Série | 000012345 / 001 | 000000088 / 001 |
| Emitente | PEDAL FORTE (fornecedor) | ESTOKE (nós) |
| Destinatário | ESTOKE (nós) | OFICINA DUAS RODAS (cliente) |
| Data de emissão | 18/11/2026 | 20/11/2026 |
| CFOP dos itens | 5102 | 5102 |
| Itens | 6 | 4 |
| Total dos produtos | R$ 13.428,60 | R$ 3.964,40 |
| Frete | R$ 350,00 | R$ 0,00 (sem frete) |
| **Valor total da nota** | **R$ 13.778,60** | **R$ 3.964,40** |

Os mesmos produtos aparecem nas duas notas com preços diferentes — custo na
entrada, preço de venda na saída —, o que permite testar casamento de produto
por código e por descrição.

## Atenção: o campo ENTRADA/SAÍDA do DANFE não é o nosso

No DANFE, o indicador `0 - ENTRADA / 1 - SAÍDA` é relativo ao **emitente**.
**As duas notas estão marcadas como `1` (saída)** — inclusive a nota de compra,
porque ela é uma venda do fornecedor. Ler esse campo direto daria o tipo errado.

Quem decide o tipo no Estokê é o CNPJ:

| Situação | Tipo no Estokê |
|---|---|
| CNPJ da empresa no **destinatário** | `ENTRADA` |
| CNPJ da empresa no **emitente** | `SAIDA` |

O CFOP confirma: `1xxx`/`2xxx` são entradas, `5xxx`/`6xxx` são saídas — sempre do
ponto de vista de quem emitiu. Nas duas amostras o CFOP é `5102`, porque as duas
foram emitidas por quem vendeu.

Consequência para a API: ela precisa conhecer o **CNPJ da própria empresa**, que
hoje não existe em lugar nenhum do backend.

## Como o parser lê estes PDFs

O texto é extraível (não é imagem). O extrator usado na API (`unpdf`) devolve o
conteúdo célula a célula — o rótulo numa linha e o valor na seguinte:

```
DATA DA EMISSAO
18/11/2026
VALOR TOTAL DA NOTA
13.778,60
```

Já a tabela de itens sai em uma linha por produto:

```
7891001 PNEU MTB 29X2.10 BORRACHA PRETA KEVLAR 40115000 000 5102 UN 24 189,90 4.557,60 4.557,60 820,37 18
```

Ordem das colunas: `CÓDIGO · DESCRIÇÃO · NCM · CST · CFOP · UN · QUANT · VLR UNIT ·
VLR TOTAL · BC ICMS · VLR ICMS · ALÍQ`.

Por isso o leitor trabalha por âncoras ("o que vem depois de DATA DA EMISSAO") e
pela chave de acesso, não por posição na página.

A nota de saída tem os campos de transportadora **vazios** (`9 - SEM FRETE`), o
que serve para testar o parser contra campos ausentes.

## Testando a análise

Com a API no ar e um token em mãos:

```bash
curl -X POST http://localhost:8085/notas-fiscais/analisar \
  -H "Authorization: Bearer <token>" \
  -F "arquivo=@nf-entrada-12345.pdf"
```

As duas amostras são lidas sem nenhum aviso: a de entrada classifica como
`ENTRADA` e a de saída como `SAIDA`, desde que `EMPRESA_CNPJ=44555666000181`
esteja no `.env`.
