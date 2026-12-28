#!/usr/bin/env bash
# Publica no Cloud Run (camada gratuita) com registros compartilhados no Firestore.
# Uso: PROJECT_ID=meu-projeto ADMIN_EMAIL=voce@tjpr.jus.br ./scripts/deploy-cloudrun.sh
set -euo pipefail

: "${PROJECT_ID:?Defina PROJECT_ID}"
: "${ADMIN_EMAIL:?Defina ADMIN_EMAIL (primeiro administrador)}"
REGION="${REGION:-us-central1}"      # região Tier 1 elegível à camada gratuita
SERVICE="${SERVICE:-admissibilidade-1vp}"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com firestore.googleapis.com

# --- Firestore (modo nativo) ---------------------------------------------------------------------
if ! gcloud firestore databases describe --database='(default)' >/dev/null 2>&1; then
  gcloud firestore databases create --database='(default)' --location="$REGION" --type=firestore-native
fi
# Os dados extraídos ficam em campos de texto grandes: sem índice (o Firestore limita entradas de índice).
gcloud firestore indexes fields update dadosJson --collection-group=casos --disable-indexes --database='(default)' || true
gcloud firestore indexes fields update dadosJson --collection-group=historico --disable-indexes --database='(default)' || true
gcloud firestore indexes fields update dadosJson --collection-group=decisoes --disable-indexes --database='(default)' || true
gcloud firestore indexes fields update dadosJson --collection-group=sistema --disable-indexes --database='(default)' || true

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
# Projetos novos não dão à conta de serviço padrão as permissões de build; sem elas o "gcloud run deploy --source" falha com "Build failed".
for PAPEL in roles/datastore.user roles/cloudbuild.builds.builder roles/artifactregistry.writer roles/logging.logWriter roles/storage.objectViewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${SA}" --role="$PAPEL" --condition=None >/dev/null
done

# O serviço, exposto à internet, roda com uma conta própria, sem permissão de build nem de escrita no registro de imagens.
RUN_SA_NOME="${SERVICE:0:26}-run"
RUN_SA="${RUN_SA_NOME}@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$RUN_SA" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$RUN_SA_NOME" --display-name="Execução do sistema de admissibilidade"
for PAPEL in roles/datastore.user roles/logging.logWriter; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${RUN_SA}" --role="$PAPEL" --condition=None >/dev/null
done

# --- Segredos (gerados uma única vez) ---------------------------------------------------------------
cria_segredo() { # nome, comando que imprime o valor
  if ! gcloud secrets describe "$1" >/dev/null 2>&1; then
    eval "$2" | tr -d '\n' | gcloud secrets create "$1" --data-file=-
    NOVO_SEGREDO="$1"
    echo ">> Segredo $1 criado."
  fi
  gcloud secrets add-iam-policy-binding "$1" --member="serviceAccount:${RUN_SA}" --role=roles/secretmanager.secretAccessor >/dev/null
}
cria_segredo session-secret "openssl rand -base64 48"
# Chave mestra que cifra (AES-256-GCM) as chaves de API gerais cadastradas pelo administrador no painel.
# Não a troque: as chaves cifradas com a anterior deixam de abrir e precisam ser cadastradas de novo.
cria_segredo chave-mestra "openssl rand -base64 48"
NOVO_SEGREDO=""
cria_segredo admin-password "openssl rand -base64 18"
SENHA_NOVA="$NOVO_SEGREDO"

# --- Imagem ------------------------------------------------------------------------------------------
# Padrão: Cloud Build (--source). Com LOCAL_BUILD=1 e Docker disponível (Cloud Shell), constrói a imagem localmente.
FONTE=(--source .)
if [ "${LOCAL_BUILD:-0}" = "1" ] && command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  REPO="${REGION}-docker.pkg.dev/${PROJECT_ID}/admissibilidade"
  IMAGEM="${REPO}/${SERVICE}:$(date +%Y%m%d-%H%M%S)"
  gcloud artifacts repositories describe admissibilidade --location="$REGION" >/dev/null 2>&1 \
    || gcloud artifacts repositories create admissibilidade --repository-format=docker --location="$REGION" --description="Imagens do sistema de admissibilidade"
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
  docker build -t "$IMAGEM" .
  docker push "$IMAGEM"
  FONTE=(--image "$IMAGEM")
fi

gcloud run deploy "$SERVICE" \
  "${FONTE[@]}" \
  --region "$REGION" \
  --service-account "$RUN_SA" \
  --allow-unauthenticated \
  --min-instances 0 \
  --max-instances 2 \
  --cpu 1 --memory 1Gi \
  --concurrency 10 \
  --timeout 3600 \
  --set-secrets SESSION_SECRET=session-secret:latest,CHAVE_MESTRA=chave-mestra:latest,ADMIN_PASSWORD=admin-password:latest \
  --set-env-vars NODE_ENV=production,STORE=firestore,ADMIN_EMAIL="$ADMIN_EMAIL"

echo
echo "URL: $(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
if [ -n "$SENHA_NOVA" ]; then
  echo "Primeiro acesso: $ADMIN_EMAIL"
  echo "Senha inicial:   $(gcloud secrets versions access latest --secret=admin-password)  (troque em 'Conta e usuários')"
fi
