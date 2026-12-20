#!/usr/bin/env bash
# Estado del pipeline, guardado en un release borrador. Uso: state.sh download | upload
# El release se busca en la lista de la API: `gh release view` puede responder
# "release not found" también cuando lo que falló fue la búsqueda del borrador.
set -euo pipefail
shopt -s inherit_errexit

NAME=data-state
FILE=.cache/state.json.gz
RELEASES="repos/$GITHUB_REPOSITORY/releases"

fail() {
  echo "::error::$1" >&2
  exit 1
}

# Imprime el id del release, o "none" si no existe.
find_release() {
  local ids
  ids=$(gh api --paginate "$RELEASES?per_page=100" \
    --jq ".[] | select(.tag_name == \"$NAME\" or .name == \"$NAME\") | .id")
  case $ids in
    '') echo none ;;
    *$'\n'*) fail "Hay más de un release $NAME: deja solo el que tiene el estado bueno." ;;
    *) echo "$ids" ;;
  esac
}

# list_assets <release> <==|!=>: "nombre id" de los estados con subida completa (==) o cortada (!=), el más nuevo primero.
list_assets() {
  gh api --paginate "$RELEASES/$1/assets?per_page=100" \
    --jq ".[] | select(.state $2 \"uploaded\" and (.name | test(\"^state-.*[.]json[.]gz\$\"))) | \"\\(.name) \\(.id)\"" |
    LC_ALL=C sort -r
}

download() {
  local release assets newest
  release=$(find_release)
  if [ "$release" = none ]; then
    echo "No existe el release $NAME: se empieza con un estado vacío."
  else
    assets=$(list_assets "$release" ==)
    [ -n "$assets" ] || fail "El release $NAME no tiene ningún estado. Si nunca llegó a tener uno, bórralo y vuelve a correr."
    newest=${assets%%$'\n'*}
    mkdir -p "$(dirname "$FILE")"
    gh api -H 'Accept: application/octet-stream' "$RELEASES/assets/${newest#* }" > "$FILE.tmp"
    gzip -t < "$FILE.tmp"
    mv "$FILE.tmp" "$FILE"
    echo "Estado descargado: ${newest% *}"
  fi
  echo "release=$release" >> "$GITHUB_OUTPUT"
}

# Con `|| return 1` porque se llama dentro de un `if`, donde `set -e` no actúa.
prune() {
  local broken old id
  broken=$(list_assets "$1" !=) || return 1
  old=$(list_assets "$1" == | tail -n +3) || return 1
  while read -r _ id; do
    [ -n "$id" ] || continue
    gh api -X DELETE --silent "$RELEASES/assets/$id" < /dev/null || return 1
  done <<< "$broken"$'\n'"$old"
}

# RELEASE es lo que encontró download: solo se crea un release si entonces y ahora no existe.
upload() {
  local release=${RELEASE:?} found name attempt
  if [ "$release" = none ]; then
    found=$(find_release)
    [ "$found" = none ] || fail "El release $NAME apareció durante la corrida: no se sube para no tapar su estado."
    release=$(gh api -X POST "$RELEASES" -f tag_name="$NAME" -f name="$NAME" \
      -f body='Estado del pipeline' -F draft=true --jq .id)
  fi

  for attempt in 1 2 3; do
    # Nombre nuevo en cada intento: una subida cortada puede dejar ocupado el anterior.
    name="state-$(date -u +%Y%m%dT%H%M%SZ).json.gz"
    if gh api -X POST --silent -H 'Content-Type: application/gzip' --input "$FILE" \
      "https://uploads.github.com/$RELEASES/$release/assets?name=$name"; then
      echo "Estado subido: $name"
      if ! prune "$release"; then
        echo "::warning::No se pudieron borrar los estados viejos; se reintenta en la próxima corrida."
      fi
      return
    fi
    [ "$attempt" = 3 ] || sleep 5
  done
  fail "No se pudo subir el estado."
}

case ${1:-} in
  download | upload) "$1" ;;
  *) fail "Uso: state.sh download | upload" ;;
esac
