#!/usr/bin/env bash
# Índices e prazo de validade do banco. Uso: ./scripts/preparar-banco.sh <banco>
set -euo pipefail
BANCO="${1:?Informe o banco}"
# Os dados extraídos ficam em campos de texto grandes: sem índice (o Firestore limita entradas de índice).
for C in casos historico decisoes sistema; do
  gcloud firestore indexes fields update dadosJson --collection-group="$C" --disable-indexes --database="$BANCO" --quiet
done
gcloud firestore indexes fields update dados --collection-group=pedacos --disable-indexes --database="$BANCO" --quiet
# O texto anonimizado das peças traz a data de validade: vencida, o próprio banco o apaga, mesmo com o sistema parado.
for C in pecas pedacos; do
  gcloud firestore fields ttls update expiraEm --collection-group="$C" --enable-ttl --database="$BANCO" --async --quiet
done
