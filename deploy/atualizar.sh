#!/bin/sh
# Atualiza (ou volta) a versão do app. Rodar na VPS como root:
#   sh /docker/meu-acessor/atualizar.sh            # último commit da main
#   sh /docker/meu-acessor/atualizar.sh <commit>   # um commit específico (40 caracteres)
#   sh /docker/meu-acessor/atualizar.sh voltar     # versão anterior
set -eu
cd /docker/meu-acessor
REPO=vschaadt-cyber/meuacessor
IMG=ghcr.io/$REPO
ler() { sed -n "s/^$1=//p" .env; }
gravar() { if grep -q "^$1=" .env; then sed -i "s/^$1=.*/$1=$2/" .env; else [ -z "$(tail -c1 .env)" ] || echo >> .env; echo "$1=$2" >> .env; fi; }

ATUAL=$(ler APP_TAG)
NOVA=${1:-}
[ "$NOVA" = voltar ] && NOVA=$(ler APP_TAG_ANTERIOR)
[ -n "$NOVA" ] || NOVA=$(wget -qO- https://api.github.com/repos/$REPO/commits/main | sed -n 's/^  "sha": "\([0-9a-f]\{40\}\)",$/\1/p' | head -1)
echo "$NOVA" | grep -qx '[0-9a-f]\{40\}' || { echo "commit inválido: $NOVA" >&2; exit 1; }

# imagem pronta: a que já está na VPS, a do ghcr (se houver acesso) ou compilada uma vez aqui
docker image inspect "$IMG:$NOVA" >/dev/null 2>&1 || docker pull "$IMG:$NOVA" 2>/dev/null ||
  docker build -t "$IMG:$NOVA" "https://github.com/$REPO.git#$NOVA"

wget -qO compose.novo "https://raw.githubusercontent.com/$REPO/$NOVA/docker-compose.yml"
grep -q APP_TAG compose.novo || { rm compose.novo; echo "esse commit é anterior à imagem pronta" >&2; exit 1; }

# backup do banco antes de trocar
if [ -n "$(docker compose ps -q db 2>/dev/null)" ]; then
  f=antes-de-atualizar-$(date +%Y%m%d-%H%M).dump
  (umask 077; docker compose exec -T db pg_dump -U acessor -Fc acessor > "$f") && docker compose exec -T db pg_restore --list < "$f" >/dev/null
  ls -t antes-de-atualizar-*.dump | tail -n +6 | xargs -r rm -f
fi

cp -p docker-compose.yml docker-compose.yml.anterior 2>/dev/null || true
mv compose.novo docker-compose.yml
if [ -n "$ATUAL" ] && [ "$ATUAL" != "$NOVA" ]; then
  gravar APP_TAG_ANTERIOR "$ATUAL"
  # contêiner nunca iniciado: impede a limpeza semanal de apagar a imagem anterior
  docker rm -f meu-acessor-imagem-anterior >/dev/null 2>&1 || true
  docker create --name meu-acessor-imagem-anterior --network none "$IMG:$ATUAL" >/dev/null
fi
gravar APP_TAG "$NOVA"
docker compose up -d

i=0
until [ "$(docker inspect -f '{{.State.Health.Status}}' meu-acessor-app-1)" = healthy ]; do
  i=$((i+1))
  if [ $i -gt 60 ]; then
    echo "app não ficou saudável; veja: docker compose logs app  (para voltar: sh atualizar.sh voltar)" >&2
    exit 1
  fi
  sleep 3
done
echo "OK: no ar na versão $NOVA"
