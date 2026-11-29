# CassAdmin — Apache Cassandra cluster + web admin UI

Big Data project: a **3-node Apache Cassandra 5.0 cluster** (Docker) and **CassAdmin**, a phpMyAdmin-style web interface for Cassandra (Node.js + Express + DataStax driver). You can create keyspaces and tables, browse and edit data, see where replicas live, trace queries, import CSV, use a CQL console, and run a **fault lab** that stops real nodes to show what happens.

The interface is in French.

| Folder | Contents |
|---|---|
| `cassandra-cluster/` | `docker-compose.yml`: Cassandra 5.0 cluster, 3 nodes (dc1, rack1-3), plus the optional `cassadmin` app service |
| `cassandra-admin/` | The CassAdmin application (`server.js`, `seed.js`, `public/`, `Dockerfile`) |
| `cassadmin.sh` | One-command launcher for Linux / macOS / WSL |
| `screenshots/` | 36 screenshots (app + terminal); `deck-jpg/` holds compressed versions for the slides |
| `rapport/` | `rapport.pdf`: the technical report (source: `rapport.html`) |
| `redesign-glass/`, `redesign-odyssey/` | Design reports and captures; `redesign-glass/tools/mock-server.mjs` is a fake API for previewing the UI without Cassandra |

---

## 1. Requirements

| | Minimum |
|---|---|
| **Docker** | Docker Engine 24+ with Compose v2 (Linux), or **Docker Desktop** (Windows / macOS) |
| **RAM** | 4 GB free for the cluster (3 × 768 MB heap + overhead). 8 GB total recommended |
| **Disk** | ~1.5 GB (Cassandra image ≈ 350 MB + data) |
| **Node.js** | 18 or newer. Only needed if you run the app outside Docker (methods B and C) |
| **Internet** | Only for the first run, to download the `cassandra:5.0` and `node` images |

Get the code:

```bash
git clone https://github.com/Rayen12348/cassadmin.git
cd cassadmin
```

(Or download the ZIP from GitHub and extract it.)

---

## 2. Install and run on any PC

### Method A: everything in Docker (recommended, works on Windows, macOS and Linux)

Only Docker is needed, and the commands are the same in PowerShell, Terminal and bash.

```bash
cd cassandra-cluster

# 1. Start the 3 nodes + the app (first start takes ≈ 2-3 min: the nodes join one by one)
docker compose --profile app up -d --build

# 2. Wait until the 3 nodes show "UN" (Up / Normal)
docker exec cass-node1 nodetool status

# 3. Load the demo dataset (ONCE ONLY: each run adds a new batch of random rows)
docker compose --profile app run --rm cassadmin node seed.js
```

Open **http://localhost:8088**.

The `cassadmin` container gets the Docker socket (`/var/run/docker.sock`), so the fault lab and `nodetool` views can control the Cassandra containers. Docker Desktop provides that socket on Windows and macOS too.

| Action | Command (from `cassandra-cluster/`) |
|---|---|
| Stop (data kept) | `docker compose --profile app stop` |
| Restart | `docker compose --profile app start` |
| App logs | `docker logs -f cassadmin` |
| Rebuild after editing the code | `docker compose --profile app up -d --build cassadmin` |
| Use another port | `CASSADMIN_PORT=9000 docker compose --profile app up -d` (PowerShell: `$env:CASSADMIN_PORT=9000` first) |
| Delete everything, including data | `docker compose --profile app down -v` |

### Method B: one-command launcher (Linux, macOS, WSL)

`cassadmin.sh` checks the requirements, starts the cluster, waits for the 3 nodes, installs npm dependencies, seeds the data if it is missing, and opens the browser.

```bash
./cassadmin.sh            # cluster + app → http://localhost:8088
./cassadmin.sh --mock     # UI preview WITHOUT Cassandra (fake data) → http://localhost:8099
./cassadmin.sh --stop     # stop the cluster (data kept)
```

Optional: put it on your PATH with `sudo ln -s "$PWD/cassadmin.sh" /usr/local/bin/cassadmin`.

> On **macOS**, Docker Desktop doesn't expose container IPs to the host, so a Node app running outside Docker only reaches node 1. Everything works except stopping node 1 in the fault lab. Use method A for the full experience.

### Method C: manual steps (Linux)

```bash
cd cassandra-cluster && docker compose up -d         # ≈ 2 min
docker exec cass-node1 nodetool status               # wait for 3 "UN" lines
cd ../cassandra-admin && npm install
npm run seed                                         # demo data (once)
npm start                                            # → http://localhost:8088
```

On **Windows without WSL**, use method A. The launcher is a bash script, and the host can't reach the containers' internal IPs.

### UI preview without Cassandra

To check the interface quickly on a low-RAM machine, run this with Node.js only (no Docker):

```bash
node redesign-glass/tools/mock-server.mjs cassandra-admin/public 8099   # → http://localhost:8099
```

---

## 3. Deploy on a server (VPS / cloud VM)

Any Linux VM with **≥ 4 GB RAM (8 GB recommended)** works, for example Ubuntu 22.04/24.04 on a cloud provider or a school server.

```bash
# 1. Install Docker (Ubuntu / Debian)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker

# 2. Get the code and start everything
git clone https://github.com/Rayen12348/cassadmin.git
cd cassadmin/cassandra-cluster
docker compose --profile app up -d --build
docker exec cass-node1 nodetool status                       # wait for 3 × UN
docker compose --profile app run --rm cassadmin node seed.js # once
```

All containers use `restart: unless-stopped`, so they come back after a reboot as long as Docker is enabled (`sudo systemctl enable docker`).

### Reaching the app

> ⚠ **CassAdmin has no login.** Anyone who can open it can delete keyspaces and stop cluster nodes, because it controls Docker. By default it listens on **127.0.0.1 only**. Don't open port 8088 directly to the Internet.

**Option 1: SSH tunnel (simplest and safest).** On your own PC:

```bash
ssh -L 8088:localhost:8088 user@your-server
```

Then open http://localhost:8088 on your PC.

**Option 2: HTTPS with a password, using Caddy.** Point a domain at the server, then:

```bash
sudo apt install -y caddy
caddy hash-password                  # type a password, copy the hash it prints
```

`/etc/caddy/Caddyfile`:

```
cassadmin.example.com {
    basic_auth {
        admin <paste-the-hash-here>
    }
    reverse_proxy 127.0.0.1:8088
}
```

```bash
sudo systemctl reload caddy          # Caddy gets the HTTPS certificate automatically
```

Open ports 80 and 443 in the firewall, and keep 8088 and 9042 closed.

### Configuration

| Variable | Where | Default | Purpose |
|---|---|---|---|
| `CASSADMIN_PORT` | compose | `8088` | Host port of the app |
| `CASSADMIN_BIND` | compose | `127.0.0.1` | Host interface. Set `0.0.0.0` only behind a protected proxy |
| `PORT` | app | `8088` | Port the Node server listens on |
| `HOST` | app | `127.0.0.1` (`0.0.0.0` in the image) | Interface the Node server listens on |
| `CASSANDRA_HOSTS` | app / seed | auto (container IPs), else `127.0.0.1` | Comma-separated Cassandra contact points |

### Updating a deployment

```bash
cd cassadmin && git pull
cd cassandra-cluster && docker compose --profile app up -d --build
```

---

## 4. Good to know

- **Fault lab:** it stops real containers. After a demo, click "Redémarrer" on each node, or run `docker start cass-node1 cass-node2 cass-node3`.
- **Port 9042 already in use:** another Cassandra is running. Stop it, or `cassadmin.sh` will offer to stop it for you.
- **A node stays `DN` / won't start:** check `docker logs cass-node2 | tail -50`. This is usually a lack of RAM, so close other apps or give Docker Desktop more memory (Settings → Resources).
- **Reset all data:** run `docker compose --profile app down -v` in `cassandra-cluster/`, then start again and re-seed.

## License

MIT
