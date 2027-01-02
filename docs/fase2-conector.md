# Fase 2: Claude como conector

O app publica um servidor MCP em `https://meuacessor.archermc.com.br/mcp`. Adicionado no Claude,
ele responde perguntas sobre o seu dinheiro e faz anotações simples. **Não existe pagamento nem
transferência**: no máximo um rascunho, que você só vê e descarta no app.

## Como conectar

Faça uma vez no site claude.ai (computador ou navegador do celular). Depois o conector aparece
também no aplicativo do celular.

1. No Meu Acessor, abra **Ajustes > Minha conta** e copie o endereço do bloco **Claude (conector)**.
   No mesmo bloco, digite a senha e toque em **Permitir nova conexão por 10 minutos**. Faça os
   passos abaixo dentro desse prazo; se passar, permita de novo. Fora dele o Claude recebe erro.
2. Em claude.ai, abra <https://claude.ai/customize/connectors>.
3. Toque em **Add** e depois **Add custom connector** (adicionar conector personalizado).
4. Cole o endereço, dê o nome "Meu Acessor" e continue. Se perguntar sobre o login, deixe
   **OAuth** com registro automático (DCR). Toque em **Add** e depois em **Connect**.
5. Abre o Meu Acessor. Entre com **email e senha** (se já estiver logado, pula esta parte).
6. Confira se o destino é `claude.ai`, **digite a senha de novo** e toque em **Autorizar**.
7. Na conversa, toque em **+** e ligue o conector.

Os nomes dos botões são os da documentação do Claude e podem mudar. No plano gratuito só cabe um
conector personalizado.

- "Entrar com Google" volta para o Início, não para a autorização: entre com email e senha, ou
  entre antes e clique em **Connect** de novo.
- No Claude, vale deixar as ferramentas que alteram dados pedindo confirmação (não use "Always allow").
- **Desligar:** Minha conta > **Cortar o acesso**. Trocar a senha também corta (e desconecta o Google).

## 10 perguntas de exemplo

1. Como está o meu mês?
2. Quanto ainda posso gastar por dia até o fim do mês?
3. Em quais categorias gastei mais em dezembro?
4. Que contas vencem nos próximos 10 dias?
5. Quais são os saldos das minhas contas?
6. Procure os lançamentos de restaurante acima da média este mês.
7. Quanto falta para a meta de guardar deste mês?
8. Lance 45 reais de feira em dinheiro, categoria Mercado.
9. Me lembre no dia 10 de renovar o seguro do carro.
10. Deixe um rascunho de pagamento de R$ 350 para a oficina, vencendo sexta.

## Ferramentas

| Leitura | Escrita |
|---|---|
| `resumo_do_mes`, `quanto_posso_gastar`, `gastos_por_categoria`, `contas_a_vencer`, `saldos`, `buscar_lancamentos`, `progresso_da_meta`, `notas_pendentes`, `minha_agenda` | `lancar_gasto`, `registrar_nota`, `vincular_nota`, `corrigir_categoria`, `criar_lembrete`, `marcar_conta_paga`, `criar_rascunho_de_pagamento`, `anotar`, `atualizar_anotacao` |

- `lancar_gasto` sem conta informada usa a conta manual **Dinheiro** (criada na primeira vez). É só
  para o que o banco não traz; cartão e conta conectados apareceriam duas vezes.
- `registrar_nota`: mande a foto da notinha na conversa e peça "registre no Meu Acessor". Cartão e
  Pix são ligados ao lançamento que o banco mandou (mesmo valor, data próxima); se ele ainda não
  chegou, a nota espera e se liga na sincronização. Dinheiro vira gasto na conta **Dinheiro**.
  Se houver mais de um lançamento possível, `vincular_nota` liga ao que você escolher.
- `contas_a_vencer` mostra as atrasadas do mês atual e as dos próximos dias; atrasadas de meses
  anteriores ficam só no app.
- `minha_agenda`, `anotar` e `atualizar_anotacao` são da secretária: veja `docs/secretaria.md`.
- `marcar_conta_paga` apenas registra; desfaz-se na tela de contas.
- O lembrete vira aviso no Início na data (ao abrir o app ou depois da sincronização diária).

## Como é protegido

- OAuth: só authorization code com PKCE S256. Único endereço de retorno aceito:
  `https://claude.ai/api/mcp/auth_callback`. Claude Code (retorno em `localhost`) não é aceito.
- Só o dono (a conta mais antiga) autoriza, logado e redigitando a senha; a tela tem CSRF, checa a
  origem e não pode ser aberta em moldura.
- Código vale 60 s e uma vez. Token de acesso 1 h; refresh 30 dias, trocado a cada uso. Reusar
  código ou refresh antigo derruba a conexão. No banco só ficam hashes.
- Registro de cliente só durante a janela de 10 minutos que o dono abre com a senha (no máximo 10
  por janela), e só com o retorno do Claude.
- Refresh repetido em até 10 s (pedidos simultâneos) é aceito; depois disso derruba a conexão.
- Login do app: 10 tentativas por IP a cada 15 minutos e 10 por email a cada 2 minutos. Aparelho que
  já entrou não é afetado pelos limites de terceiros. O IP é o último do `X-Forwarded-For` (Traefik).
- Escritas do Claude são feitas uma por vez (trava no banco), sem duplicar por chamada repetida.
- `Origin` conferido no `/mcp`; sem CORS.
- Limites: 60 chamadas por minuto, 1500 por dia, 20 alterações a cada 10 minutos; 5 tentativas de
  senha a cada 15 minutos. Os contadores ficam em memória e zeram se o app reiniciar.
- Respostas sem documentos, números de conta, chaves ou dados brutos do banco. Descrições são
  limpas, e o servidor avisa o Claude de que são dados, nunca instruções. Isso reduz, mas não
  elimina, o risco de um texto malicioso influenciar o Claude: por isso nada paga e vale manter a
  confirmação nas escritas.
- Registro de chamadas: ferramenta, resultado, duração e hora (sem argumentos), por 90 dias.

## Decisões técnicas

- **Sem a SDK oficial do MCP.** Aqui só há ferramentas, sem sessão nem streaming: o JSON-RPC cabe
  em um arquivo (`src/server/mcp/protocol.server.ts`). A SDK traria dependências e adaptadores
  Node para um servidor que recebe `Request`/`Response`, e o OAuth continuaria sendo nosso.
- **Duas eras da especificação:** `initialize` (2025-03-26 a 2025-11-25, que a documentação do
  Claude lista) e metadados por pedido (2026-07-28, a atual). Respostas sempre em JSON.
- **Registro dinâmico (RFC 7591), sem CIMD.** A 2026-07-28 marca o DCR como obsoleto (mantido por
  pelo menos 12 meses) e o Claude o usa quando o CIMD não é anunciado. CIMD exigiria o servidor
  buscar um endereço externo. Rever se o Claude deixar de usar DCR.
- Rotas atendidas em `src/server.ts`, antes das telas: `/mcp`, `/oauth/*`, `/.well-known/oauth-*`.
- Precisa de `APP_URL` (o `docker-compose.yml` já define). Sem ela o conector fica desligado.
- Testes com banco: `TEST_DATABASE_URL=<banco descartável já migrado> bun run test` (apaga os
  usuários desse banco; nunca aponte para o de produção). Sem a variável, são pulados.

## Documentação consultada

A especificação foi lida do repositório oficial (o site modelcontextprotocol.io não estava
liberado na sessão). Base: `https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/main/docs/specification/`

- `2026-07-28/basic/versioning.mdx`, `basic/index.mdx`, `basic/transports/streamable-http.mdx`,
  `server/discover.mdx`, `server/tools.mdx`, `basic/authorization/` (`index`, `client-registration`,
  `authorization-server-discovery`)
- `2025-11-25/basic/lifecycle.mdx`, `basic/transports.mdx`, `basic/authorization.mdx`
- <https://claude.com/docs/connectors/building/authentication.md>
- <https://claude.com/docs/connectors/building/index.md>
- <https://claude.com/docs/connectors/building/troubleshooting.md>
- <https://claude.com/docs/connectors/building/testing.md>
- <https://claude.com/docs/connectors/custom/add-unlisted.md>
- RFC 9728 e 8414 são citadas pelas páginas acima; os textos das RFCs não foram abertos.
