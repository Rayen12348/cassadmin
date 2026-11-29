// Jeu de données de démonstration : boutique en ligne + capteurs IoT
import cassandra from 'cassandra-driver';
const { types } = cassandra;
const client = new cassandra.Client({ contactPoints: (process.env.CASSANDRA_HOSTS || '127.0.0.1').split(','), localDataCenter: 'dc1',
  queryOptions: { consistency: types.consistencies.localQuorum, prepare: true } });

const DDL = [
  `CREATE KEYSPACE IF NOT EXISTS boutique WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3}`,
  `CREATE KEYSPACE IF NOT EXISTS iot WITH replication = {'class': 'NetworkTopologyStrategy', 'dc1': 3}`,
  `CREATE TABLE IF NOT EXISTS boutique.clients (
     client_id uuid PRIMARY KEY, nom text, email text, ville text, inscrit_le timestamp,
     centres_interet set<text>, fidelite int) WITH comment = 'Fiche client (accès par identifiant)'`,
  `CREATE TABLE IF NOT EXISTS boutique.produits (
     categorie text, produit_id uuid, nom text, prix decimal, stock int, tags set<text>, attributs map<text, text>,
     PRIMARY KEY (categorie, produit_id)) WITH comment = 'Catalogue partitionné par catégorie'`,
  `CREATE TABLE IF NOT EXISTS boutique.commandes_par_client (
     client_id uuid, date_commande timestamp, commande_id timeuuid, montant decimal, statut text, articles list<text>,
     PRIMARY KEY (client_id, date_commande, commande_id))
     WITH CLUSTERING ORDER BY (date_commande DESC, commande_id ASC) AND comment = 'Historique des commandes : 1 partition par client, triée par date'`,
  `CREATE TABLE IF NOT EXISTS boutique.vues_produit (produit_id uuid PRIMARY KEY, vues counter) WITH comment = 'Compteurs distribués'`,
  `CREATE TABLE IF NOT EXISTS iot.mesures_capteurs (
     capteur_id text, jour date, instant timestamp, temperature float, humidite float, batterie int,
     PRIMARY KEY ((capteur_id, jour), instant))
     WITH CLUSTERING ORDER BY (instant DESC)
     AND compaction = {'class': 'TimeWindowCompactionStrategy', 'compaction_window_unit': 'DAYS', 'compaction_window_size': 1}
     AND default_time_to_live = 2592000 AND comment = 'Série temporelle : partition (capteur, jour), TTL 30 jours'`,
  `CREATE INDEX IF NOT EXISTS clients_ville_idx ON boutique.clients (ville) USING 'sai'`,
];

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rnd = (a, b) => a + Math.random() * (b - a);
const PRENOMS = ['Amine', 'Yasmine', 'Mehdi', 'Sarra', 'Youssef', 'Ines', 'Skander', 'Nour', 'Aziz', 'Mariem', 'Omar', 'Lina', 'Hamza', 'Eya', 'Karim', 'Rania', 'Walid', 'Salma', 'Bilel', 'Asma'];
const NOMS = ['Ben Ali', 'Trabelsi', 'Gharbi', 'Jebali', 'Hammami', 'Mansouri', 'Ayari', 'Bouazizi', 'Chaabane', 'Dridi', 'Ferchichi', 'Khelifi', 'Mejri', 'Sassi', 'Zouari'];
const VILLES = ['Tunis', 'Sfax', 'Sousse', 'Monastir', 'Bizerte', 'Nabeul', 'Gabès', 'Kairouan', 'Ariana', 'Djerba'];
const INTERETS = ['musique', 'sport', 'tech', 'cuisine', 'voyage', 'cinéma', 'lecture', 'gaming', 'mode', 'photo'];
const CATALOGUE = {
  informatique: ['Ordinateur portable 14"', 'Souris sans fil', 'Clavier mécanique', 'Écran 27" 4K', 'SSD NVMe 1 To', 'Casque Bluetooth', 'Webcam HD', 'Hub USB-C', 'Imprimante laser', 'Routeur Wi-Fi 6'],
  maison: ['Cafetière expresso', 'Aspirateur robot', 'Lampe de bureau LED', 'Bouilloire inox', 'Purificateur d\'air', 'Mixeur plongeant', 'Ventilateur colonne', 'Fer à repasser vapeur'],
  livres: ['Designing Data-Intensive Applications', 'Cassandra: The Definitive Guide', 'Le Petit Prince', 'L\'Étranger', 'Clean Code', 'Big Data et Machine Learning', 'Sapiens', 'Les Misérables'],
  sport: ['Tapis de yoga', 'Haltères 2×10 kg', 'Vélo d\'appartement', 'Ballon de football', 'Raquette de padel', 'Montre GPS running', 'Corde à sauter'],
  telephonie: ['Smartphone 128 Go', 'Coque silicone', 'Chargeur rapide 65 W', 'Écouteurs sans fil', 'Batterie externe 20 000 mAh', 'Support voiture'],
};
const STATUTS = ['livrée', 'livrée', 'livrée', 'expédiée', 'en préparation', 'annulée'];

async function parallel(items, fn, width = 64) {
  let i = 0; await Promise.all(Array.from({ length: width }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } }));
}

await client.connect();
for (const s of DDL) { await client.execute(s); }
console.log('✔ Schéma créé');

// Produits
const produits = [];
for (const [cat, noms] of Object.entries(CATALOGUE)) for (const nom of noms)
  produits.push({ cat, id: types.Uuid.random(), nom, prix: (Math.round(rnd(9, 2400) * 100) / 100).toFixed(2), stock: Math.floor(rnd(0, 300)) });
await parallel(produits, (p) => client.execute(
  'INSERT INTO boutique.produits (categorie, produit_id, nom, prix, stock, tags, attributs) VALUES (?, ?, ?, ?, ?, ?, ?)',
  [p.cat, p.id, p.nom, types.BigDecimal.fromString(p.prix), p.stock, [pick(['promo', 'nouveau', 'best-seller', 'éco']), p.cat],
    { garantie: pick(['1 an', '2 ans', '3 ans']), origine: pick(['Tunisie', 'France', 'Allemagne', 'Chine', 'Japon']) }]));
await parallel(produits, (p) => client.execute('UPDATE boutique.vues_produit SET vues = vues + ? WHERE produit_id = ?',
  [types.Long.fromNumber(Math.floor(rnd(10, 9000))), p.id]));
console.log(`✔ ${produits.length} produits + compteurs de vues`);

// Clients
const clients = Array.from({ length: 200 }, () => {
  const prenom = pick(PRENOMS), nom = pick(NOMS);
  return { id: types.Uuid.random(), nom: `${prenom} ${nom}`,
    email: `${prenom}.${nom.replace(/\s/g, '')}${Math.floor(rnd(1, 999))}@exemple.tn`.toLowerCase(),
    ville: pick(VILLES), inscrit: new Date(Date.now() - rnd(0, 3 * 365) * 864e5),
    interets: [...new Set([pick(INTERETS), pick(INTERETS), pick(INTERETS)])], fidelite: Math.floor(rnd(0, 5000)) };
});
await parallel(clients, (c) => client.execute(
  'INSERT INTO boutique.clients (client_id, nom, email, ville, inscrit_le, centres_interet, fidelite) VALUES (?, ?, ?, ?, ?, ?, ?)',
  [c.id, c.nom, c.email, c.ville, c.inscrit, c.interets, c.fidelite]));
console.log(`✔ ${clients.length} clients`);

// Commandes
const commandes = [];
for (const c of clients) for (let i = 0, n = Math.floor(rnd(0, 9)); i < n; i++) {
  const arts = Array.from({ length: Math.floor(rnd(1, 4)) }, () => pick(produits));
  commandes.push([c.id, new Date(Date.now() - rnd(0, 365) * 864e5), types.TimeUuid.now(),
    types.BigDecimal.fromString(arts.reduce((s, a) => s + +a.prix, 0).toFixed(2)), pick(STATUTS), arts.map((a) => a.nom)]);
}
await parallel(commandes, (v) => client.execute(
  'INSERT INTO boutique.commandes_par_client (client_id, date_commande, commande_id, montant, statut, articles) VALUES (?, ?, ?, ?, ?, ?)', v));
console.log(`✔ ${commandes.length} commandes`);

// Capteurs IoT : 6 capteurs × 3 jours × 1 mesure / 15 min
const mesures = [];
const capteurs = ['serre-tunis-01', 'serre-tunis-02', 'entrepot-sfax-01', 'datacenter-sousse-01', 'datacenter-sousse-02', 'oliveraie-kairouan-01'];
for (const cap of capteurs) for (let d = 0; d < 3; d++) {
  const day = new Date(); day.setUTCHours(0, 0, 0, 0); day.setUTCDate(day.getUTCDate() - d);
  const base = cap.startsWith('datacenter') ? 21 : cap.startsWith('oliveraie') ? 17 : 24;
  for (let k = 0; k < 96; k++) {
    const t = new Date(day.getTime() + k * 15 * 60000); if (t > new Date()) break;
    const h = k / 4;
    mesures.push([cap, types.LocalDate.fromDate(day), t,
      +(base + 5 * Math.sin((h - 9) / 24 * 2 * Math.PI) + rnd(-0.6, 0.6)).toFixed(2),
      +(55 - 15 * Math.sin((h - 9) / 24 * 2 * Math.PI) + rnd(-3, 3)).toFixed(1), Math.max(5, 100 - d * 4 - Math.floor(k / 12))]);
  }
}
await parallel(mesures, (v) => client.execute(
  'INSERT INTO iot.mesures_capteurs (capteur_id, jour, instant, temperature, humidite, batterie) VALUES (?, ?, ?, ?, ?, ?)', v));
console.log(`✔ ${mesures.length} mesures de capteurs`);

await client.shutdown();
console.log('✔ Jeu de données prêt');
