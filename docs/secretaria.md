# Secretária

Compromissos, pendências e recados da vida pessoal, na tela `/secretaria` e no conector do Claude.

## Como funciona

- O Claude lê o WhatsApp pessoal pelo conector do Gestão (somente leitura), escolhe o que pede ação e
  anota aqui com `anotar`. O app não fala com o WhatsApp nem com o Gestão, e não guarda a conversa: só
  a anotação curta e o id da mensagem de origem.
- **Nada é enviado a ninguém.** Concluir um recado no app não responde a pessoa.
- Compromisso tem dia e sai da lista depois que passa. Pendência é algo a fazer. Recado é alguém
  esperando resposta. Os lembretes de `criar_lembrete` aparecem junto.
- `TodayCard` (Início) mostra o que é de hoje, está atrasado ou espera resposta.
- O app não toca alarme. Para avisar no celular, peça ao Claude para pôr também no Google Agenda.

## Regras

- A mesma mensagem nunca vira duas anotações, nem volta depois de concluída ou descartada.
- Sem mensagem de origem, repetido é: aberto, mesmo tipo, título, pessoa, dia e hora.
- O que o dono digita fica como ele escreveu. O que vem do Claude é gravado sem documentos e números
  longos, e tudo que sai para o Claude é mascarado.
- No máximo 300 anotações abertas.

Código: `core/secretary/agenda.ts`, `server/secretary.server.ts`, `server/mcp/secretary-tools.server.ts`.
