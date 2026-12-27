#!/usr/bin/env bash
# Muda o banco de dados (Firestore) para São Paulo. O local de um banco não pode ser alterado: cria-se outro, copia-se tudo,
# confere-se documento a documento e só então o sistema passa a usá-lo. O banco antigo não é alterado nem apagado.
# Durante a cópia o sistema abre, mas não grava. Se algo falhar, volta sozinho a usar o banco antigo.
# Rode no Cloud Shell, com ninguém usando o sistema:  PROJECT_ID=meu-projeto ./scripts/migrar-brasil.sh
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PROJECT_ID:?Defina PROJECT_ID}"
REGION="${REGION:-us-central1}"                 # região do Cloud Run (não muda)
SERVICE="${SERVICE:-admissibilidade-1vp}"
ORIGEM='(default)'
DESTINO="${DESTINO:-admissibilidade-br}"
LOCAL='southamerica-east1'

gcloud config set project "$PROJECT_ID"

atual="$(gcloud run services describe "$SERVICE" --region "$REGION" --format=json | grep -c '"FIRESTORE_DATABASE"' || true)"
if [ "$atual" != "0" ]; then
  echo "O sistema já usa outro banco (FIRESTORE_DATABASE está definido). Nada foi feito."
  exit 0
fi

echo ">> 1/5 Banco em São Paulo"
if ! gcloud firestore databases describe --database="$DESTINO" >/dev/null 2>&1; then
  gcloud firestore databases create --database="$DESTINO" --location="$LOCAL" --type=firestore-native --delete-protection
fi
achado="$(gcloud firestore databases describe --database="$DESTINO" --format='value(locationId)')"
[ "$achado" = "$LOCAL" ] || { echo "O banco $DESTINO está em '$achado', não em $LOCAL. Nada foi mudado."; exit 1; }

echo ">> 2/5 Índices e prazo de 20 dias das peças"
./scripts/preparar-banco.sh "$DESTINO"

echo ">> 3/5 Dependências da cópia"
npm ci --omit=dev --no-audit --no-fund

echo ">> 4/5 Sistema em manutenção (sem gravar) e cópia"
desfazer() {
  echo "!! Interrompido: o sistema volta a gravar no banco antigo."
  gcloud run services update "$SERVICE" --region "$REGION" --remove-env-vars MANUTENCAO --quiet
}
trap desfazer EXIT
gcloud run services update "$SERVICE" --region "$REGION" --update-env-vars MANUTENCAO=1 --quiet
sleep 20 # pedidos que já estavam em curso
GOOGLE_CLOUD_PROJECT="$PROJECT_ID" node scripts/copiar-banco.mjs "$PROJECT_ID" "$ORIGEM" "$DESTINO"

echo ">> 5/5 Sistema passa a usar o banco de São Paulo"
gcloud run services update "$SERVICE" --region "$REGION" \
  --update-env-vars "FIRESTORE_DATABASE=$DESTINO,FIRESTORE_LOCAL=$LOCAL" --remove-env-vars MANUTENCAO --quiet
trap - EXIT

cat <<FIM

Pronto. Confira no sistema: os registros aparecem, e em Configurações > Custos e espaço o local é "São Paulo, Brasil".

Para voltar ao banco antigo (o que for gravado depois da mudança fica só no novo):
  gcloud run services update $SERVICE --region $REGION --remove-env-vars FIRESTORE_DATABASE,FIRESTORE_LOCAL

O banco antigo continua no exterior, com a cópia dos registros. Depois de conferir tudo, apague-o (não há volta):
  gcloud firestore databases delete --database='(default)'
FIM
