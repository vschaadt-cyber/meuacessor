# Fase 3: Google Agenda e Drive

Enquanto não for configurado, o bloco **Minha conta > Google Agenda e Drive** só mostra o que falta
e o clipe de anexo não aparece.

## O que o app faz

- **Agenda:** calendário próprio "Meu Acessor" com os vencimentos das contas (mês atual e seguinte),
  o fechamento da fatura dos cartões pessoais (cartão dentro do orçamento e com dia de fechamento),
  a revisão semanal (domingo, 18h, 15 min) e o fechamento mensal (dia 1). Conta a pagar avisa na
  véspera às 9h; conta paga vira "Pago: ..." sem aviso. Os valores aparecem no título do evento.
- **Drive:** pasta `Meu Acessor/ano/mês`, com a planilha (CSV) do mês anterior e os anexos enviados
  pelo clipe em **Contas do mês** (boleto se a conta está em aberto, comprovante se está paga; foto ou
  PDF até 5 MB). O app nunca cria compartilhamento.
- **Quando atualiza:** uma vez por dia (depois do banco), ao marcar uma conta como paga e no botão
  **Atualizar agora**. Na terceira falha do dia, ou quando o acesso cai, aparece um aviso no Início.

## Passo a passo do dono

Em <https://console.cloud.google.com>, num projeto seu. Os nomes dos menus podem mudar.

1. **APIs e serviços > Biblioteca:** ative **Google Calendar API** e **Google Drive API**.
2. **Google Auth Platform > Branding:** nome "Meu Acessor" e seu email.
3. **Audience (público):** tipo **External**. Depois toque em **Publish app**, para o status ficar
   **In production** (veja abaixo por quê).
4. **Data Access (escopos):** adicione
   `https://www.googleapis.com/auth/calendar.app.created` e
   `https://www.googleapis.com/auth/drive.file`.
5. **Clients:** crie (ou edite) um cliente do tipo **Web application** com os URIs de redirecionamento:
   - `https://meuacessor.archermc.com.br/auth/google/agenda` (Agenda e Drive)
   - `https://meuacessor.archermc.com.br/auth/google/callback` (login com Google, se quiser usar)
6. Na VPS, em `/docker/meu-acessor/.env` (`APP_DOMAIN` já existe):

   ```
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_ALLOWED_EMAILS=seu@gmail.com
   GOOGLE_TOKEN_KEY=...      # gere com: openssl rand -base64 48
   ```

7. Atualize o app (`sh /docker/meu-acessor/atualizar.sh`), que já traz o `docker-compose.yml` novo.
   Se a versão já estiver no ar, `docker compose up -d` recria o contêiner com o `.env` novo.
8. No app: **Minha conta**, digite a senha, **Conectar Google**. Na tela "O Google não verificou este
   app", toque em **Avançado** e continue; marque as duas permissões.

Com `GOOGLE_CLIENT_ID` preenchido, a tela de login passa a mostrar "Entrar com Google", que só aceita
os emails de `GOOGLE_ALLOWED_EMAILS`.

## Por que não deixar em "Testing"

Com público External e status **Testing**, o Google faz o refresh token vencer em **7 dias** (a exceção
é só para quem pede apenas nome, email e perfil): o app cairia toda semana. Em **In production** sem
verificação, para uso próprio (menos de 100 usuários) continua funcionando, só com o aviso de app não
verificado. Se você conectou enquanto estava em Testing, desconecte e conecte de novo depois de publicar.

## Decisões

- **Escopos.** `calendar.events` não serve: `calendars.insert` não o aceita. `calendar.app.created`
  cria o calendário secundário e mexe nos eventos só dele; não lê sua agenda. `drive.file` só alcança o
  que o app criou. Os dois dispensam `calendar.events`.
- **Separado do login**, com senha do app para iniciar, `state` de uso único preso a cookie, banco e
  usuário, e só o dono conecta.
- **Token.** Refresh token cifrado com AES-256-GCM; a chave é derivada (HKDF) de `GOOGLE_TOKEN_KEY`,
  que fica só no `.env`: não está no banco nem no dump. Perdeu ou trocou a chave: conecte de novo.
  O token de acesso não é guardado.
- **Desconectar** revoga no Google e apaga o token (a revogação vale para o app todo, então o "Entrar
  com Google" volta a pedir consentimento). O calendário e os arquivos continuam na sua conta.
- **Trocar a senha** (no app ou com `scripts/create-user.mjs`) também desconecta o Google: revoga em
  melhor esforço, apaga o token e os pedidos de autorização pendentes. Depois é só conectar de novo.
  Se o script avisar que não revogou, remova o acesso em <https://myaccount.google.com/connections>.
- **Uma gravação no Drive por vez** (trava em memória por usuário), para envios simultâneos não
  criarem pastas repetidas.
- **Sem duplicar:** ids de evento derivados da chave, mapa `google_items` e, no Drive, a marca
  `appProperties`. Evento que você apagar à mão só volta se a conta mudar.
- **Sem dependências novas** (`fetch` e `node:crypto`).
- Migração `010_google.sql`: tabelas novas; no `fin_notices` só amplia a lista de tipos de aviso.

## Testado e não testado

Testado com Google simulado (`src/server/gsync/google.test.ts`) e no build de produção com o navegador.
**Não testado contra o Google real** (não há credenciais).

## Fontes

A sessão não abria `developers.google.com` nem `support.google.com`: as páginas abaixo foram vistas só
por trechos da busca, e os endpoints e escopos foram conferidos nas bibliotecas oficiais do Google no npm
(`@googleapis/calendar` 20.2.0, `@googleapis/drive` 28.0.0, `google-auth-library`).

- Validade do refresh token: <https://developers.google.com/identity/protocols/oauth2>
- OAuth para servidor web: <https://developers.google.com/identity/protocols/oauth2/web-server>
- Criar calendário: <https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert>
- Escopos do Drive: <https://developers.google.com/workspace/drive/api/guides/api-specific-auth>
- Envio de arquivo: <https://developers.google.com/workspace/drive/api/guides/manage-uploads>
- Busca por `appProperties`: <https://developers.google.com/workspace/drive/api/guides/search-files>
- App não verificado: <https://support.google.com/cloud/answer/13463817>

Confirme no console: a classificação do `calendar.app.created` (a busca não a mostrou) e se o
**Publish app** pede algum campo a mais no Branding.
