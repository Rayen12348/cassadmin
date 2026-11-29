#!/usr/bin/env bash
# CassAdmin — tout lancer en une commande, depuis n'importe quel dossier.
#   cassadmin           cluster Cassandra (3 nœuds) + application → http://localhost:8088
#   cassadmin --mock    aperçu de l'interface SANS Cassandra (données simulées) → http://localhost:8099
#   cassadmin --stop    arrête le cluster (les données sont conservées)
set -euo pipefail

ROOT="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"   # suit le lien symbolique
CLUSTER="$ROOT/cassandra-cluster"
APP="$ROOT/cassandra-admin"
PORT="${PORT:-8088}"

c() { printf '\033[%sm%s\033[0m\n' "$1" "$2"; }
step() { c '1;36' "▸ $*"; }
ok()   { c '1;32' "✔ $*"; }
die()  { c '1;31' "✘ $*"; exit 1; }
open_browser() { (sleep 2; xdg-open "$1" >/dev/null 2>&1 || true) & }

case "${1:-}" in
  --stop)
    step "Arrêt du cluster Cassandra…"
    docker compose -f "$CLUSTER/docker-compose.yml" stop
    ok "Cluster arrêté (données conservées dans les volumes Docker)."; exit 0 ;;
  --mock)
    command -v node >/dev/null || die "Node.js introuvable."
    ok "Aperçu sans Cassandra → http://localhost:8099  (Ctrl+C pour quitter)"
    open_browser "http://localhost:8099"
    exec node "$ROOT/redesign-glass/tools/mock-server.mjs" "$APP/public" 8099 ;;
  -h|--help) sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  "") ;;
  *) die "Option inconnue : $1  (voir --help)" ;;
esac

# ── 1. Prérequis ────────────────────────────────────────────────────────────
command -v docker >/dev/null || die "Docker n'est pas installé."
command -v node   >/dev/null || die "Node.js n'est pas installé."
docker info >/dev/null 2>&1 || die "Le démon Docker ne tourne pas → sudo systemctl start docker"

# ── 2. Cluster ──────────────────────────────────────────────────────────────
# Port 9042 déjà pris par un AUTRE conteneur (ex. un autre projet Cassandra) ?
holder=$(docker ps --filter publish=9042 --format '{{.Names}}' | grep -v '^cass-node1$' || true)
if [ -n "$holder" ]; then
  proj=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' $holder | head -1)
  dir=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' $holder | head -1)
  if [ -n "$proj" ]; then targets=$(docker ps -q --filter "label=com.docker.compose.project=$proj")
  else targets=$(docker ps -q --filter publish=9042); fi
  c '1;33' "⚠ Le port 9042 est occupé par un autre Cassandra : $(echo $holder)${dir:+  (projet $dir)}"
  [ -t 0 ] || die "Arrêtez-le d'abord : docker stop $(echo $holder)"
  read -rp "   Arrêter ce projet pour lancer CassAdmin ? (ses données sont conservées) [o/N] " a
  [[ "$a" =~ ^[oOyY]$ ]] || die "Annulé. Les deux clusters ne peuvent pas tourner en même temps (même port 9042)."
  step "Arrêt de $(echo $holder)${proj:+ et du reste du projet « $proj »}…"
  docker stop $targets >/dev/null
  ok "Port 9042 libéré."
elif (exec 3<>/dev/tcp/127.0.0.1/9042) 2>/dev/null && ! docker ps --format '{{.Names}}' | grep -q '^cass-node1$'; then
  die "Le port 9042 est utilisé par un programme hors Docker : sudo ss -ltnp | grep 9042"
fi

if ! docker image inspect cassandra:5.0 >/dev/null 2>&1; then
  step "Image cassandra:5.0 absente — téléchargement (≈ 350 Mo, connexion Internet requise)…"
fi
step "Démarrage du cluster Cassandra (3 nœuds)…"
docker compose -f "$CLUSTER/docker-compose.yml" up -d

step "Attente des 3 nœuds « UN » (≈ 1-2 min au premier démarrage)…"
for i in $(seq 1 60); do                       # 60 × 5 s = 5 min max
  up=$(docker exec cass-node1 nodetool status 2>/dev/null | grep -c '^UN' || true)
  printf '\r   %s/3 nœuds prêts  (%ss)   ' "$up" "$((i * 5))"
  [ "$up" -ge 3 ] && break
  sleep 5
done
echo
[ "${up:-0}" -ge 3 ] || die "Le cluster n'est pas prêt après 5 min. Diagnostic : docker logs cass-node1 | tail"
ok "Cluster opérationnel (3/3 UP)."

# ── 3. Application ──────────────────────────────────────────────────────────
cd "$APP"
if [ ! -d node_modules/cassandra-driver ] || [ ! -d node_modules/express ]; then
  step "Installation des dépendances npm…"; npm install --no-fund --no-audit
fi

if ! docker exec cass-node1 cqlsh -e "DESCRIBE KEYSPACE boutique" >/dev/null 2>&1; then
  step "Jeu de données absent — chargement (npm run seed)…"; npm run seed
fi

if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  ok "CassAdmin tourne déjà → http://localhost:$PORT"; open_browser "http://localhost:$PORT"; exit 0
fi

ok "Lancement de CassAdmin → http://localhost:$PORT   (Ctrl+C arrête l'application ; le cluster reste actif — « cassadmin --stop » pour l'arrêter)"
open_browser "http://localhost:$PORT"
PORT="$PORT" exec npm start
