#!/usr/bin/env bash
# Índices e prazo de validade do banco. Uso: ./scripts/preparar-banco.sh <banco>
set -euo pipefail
BANCO="${1:?Informe o banco}"
# Repetir o ajuste enquanto o anterior está em curso dá erro, sem prejuízo: avisa e segue.
avisar() { echo "Aviso: o ajuste da coleção $1 não foi aplicado agora (pode já estar em andamento). Confira a mensagem acima."; }
# Os dados extraídos ficam em campos de texto grandes: sem índice (o Firestore limita entradas de índice).
for C in casos historico decisoes sistema; do
  gcloud firestore indexes fields update dadosJson --collection-group="$C" --disable-indexes --database="$BANCO" --quiet || avisar "$C"
done
gcloud firestore indexes fields update dados --collection-group=pedacos --disable-indexes --database="$BANCO" --quiet || avisar pedacos
# O texto anonimizado das peças traz a data de validade: vencida, o próprio banco o apaga, mesmo com o sistema parado.
for C in pecas pedacos; do
  gcloud firestore fields ttls update expiraEm --collection-group="$C" --enable-ttl --database="$BANCO" --async --quiet || avisar "$C"
done
