# Fase 4: Sicoob só leitura (aguardando)

Ainda não há código. O portal oficial (developers.sicoob.com.br) bloqueia acesso de fora do
Brasil, e as fontes de terceiros divergem nos nomes das permissões. Nada foi escrito a partir delas.

## O que pedir ao gerente da cooperativa

1. "Quero acesso às APIs do Sicoob na minha conta **pessoa física**. É permitido? O que precisa ser liberado?"
2. APIs: **Conta Corrente** (saldo e extrato), **Poupança**, **Cobrança Bancária Pagamentos** (DDA
   e boletos) e, para a Fase 5, **Pix Pagamentos**.
3. Acesso ao **sandbox** (ambiente de teste).

## O que você faz

1. Comprar um certificado **e-CPF A1** (arquivo, validade de 1 ano) em uma certificadora. Não envie
   o arquivo nem a senha por chat, e-mail ou GitHub.
2. Em developers.sicoob.com.br, criar um **aplicativo novo, só seu**, e obter o `client_id`.
   Nunca reutilizar os das empresas.
3. Baixar do portal os arquivos **Swagger/OpenAPI** das APIs acima e me enviar. Eles não têm segredo
   e são a base para escrever e testar a integração.

## Regras já decididas para quando chegar

- Somente leitura nesta fase.
- Uma fonte principal por conta: a conta que passar para o Sicoob deixa de ser lida pela Pierre,
  para não duplicar lançamentos.
- Certificado e chave só no serviço isolado, fora do repositório, do log e do backup comum.
