# Estokê Mobile

App React Native (Expo) do Estokê. Consome a API em `../estoke-api`.

## Rodando

```bash
npm install
npm start
```

Depois leia o QR Code com o app Expo Go, ou use `npm run android` / `npm run ios` / `npm run web`.

## Apontando para a API

O endereço fica em `.env` (copie de `.env.example`):

```
EXPO_PUBLIC_API_URL=http://localhost:8085
```

Pode deixar `localhost`: em desenvolvimento o app troca esse host pelo IP do
computador que está rodando o Metro (função `resolverApiUrl` em `src/api.ts`).
Isso é necessário porque, dentro do celular, `localhost` apontaria para o
próprio aparelho. Um endereço que não seja local (homologação, produção, um IP
fixo) é usado exatamente como está.

Para o celular conseguir falar com a API:

- celular e computador precisam estar **na mesma rede**;
- a API precisa aceitar conexões externas — ela já escuta em `0.0.0.0:8085`;
- o firewall do Windows precisa liberar a porta `8085`.

Para conferir rapidamente, abra `http://SEU_IP:8085/usuarios/login` no navegador
do próprio celular: qualquer resposta da API (inclusive um erro) já prova que a
rede está liberada.

## Estrutura

```
app/                 rotas (expo-router)
  _layout.tsx        provider de auth + redireciona para /login sem token
  login.tsx          entrar e criar conta
  (tabs)/            Início, Estoque, Notas, Mais
  produto.tsx        formulário de produto (novo e edição)
  nota.tsx           formulário de nota fiscal
src/
  api.ts             chamadas HTTP e tipos
  auth.tsx           contexto de autenticação
  storage.ts         token no SecureStore (localStorage no web)
  useDados.ts        carrega estoque + notas e deriva os números do início
  theme.ts           cores, espaçamentos e o limite de estoque baixo
  format.ts          moeda, datas e saudação
  components/ui.tsx  Cartao, Secao, Botao, Campo, Topo, Etiqueta, Vazio
```

O token vai em `Authorization: Bearer` em toda chamada e fica guardado no
SecureStore. Sem token válido, o app volta para o login.

O que o início mostra é calculado do que a API devolve: total de produtos,
valor somado (`quantidade x valor`), itens com quantidade até
`LIMITE_ESTOQUE_BAIXO` (em `src/theme.ts`), contagem de notas por tipo e as
últimas movimentações por `criado_em`.
