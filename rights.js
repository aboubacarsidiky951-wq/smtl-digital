// Droits d'écriture par métier : quelles familles de données chaque application peut modifier.
// "*" = tout. Les clés de DIRECTION_ONLY ne sont modifiables que par la direction.
// Modifiez ce fichier pour ajuster les droits, puis redémarrez le serveur.
const SHARED = ["notifs", "audit", "remind", "remLog", "press", "reports", "locInit", "deptInit"]; // fil de notifications, journal, rappels : tous les métiers
const DIRECTION_ONLY = ["cfg", "routes", "bureaus"]; // tarifs, paramètres, guichets
const WRITE = {
  direction: "*",
  compta: ["ledger", "staff", "fuel", "fuelOrders", "orders"],
  magasin: ["parts", "movs", "orders", "ivs"],
  garage: ["ivs", "parts", "movs", "orders", "vehicles"],
  guichet: ["tickets", "parcels", "deps", "ledger", "claims"],
  bagagiste: ["tickets", "parcels", "deps", "ledger", "claims"],
  controleur: ["controls", "tickets", "claims"],
  chauffeur: ["deps", "vehicles", "ivs", "drivers", "gps", "shifts", "safetyAlerts", "fuel", "tickets"],
  logistique: ["deps", "vehicles", "drivers", "gps", "trips", "shifts", "parcels", "mail", "staff", "contracts", "fuel", "fuelOrders", "stations", "tank", "tickets"],
  rh: ["staff", "contracts", "leaves", "sanctions", "drivers"],
  secretariat: ["mail", "rdv"],
  pompiste: ["fuel", "stations", "tank"],
  securite: ["safetyAlerts", "sources", "gps"]
};
const KNOWN = [...new Set([...SHARED, ...DIRECTION_ONLY, ...Object.values(WRITE).filter(Array.isArray).flat()])];
function canWrite(role, key) {
  if (!/^[A-Za-z0-9_]{1,40}$/.test(key) || key === "accounts" || key === "__loaded") return false;
  if (WRITE[role] === "*") return true;
  if (DIRECTION_ONLY.includes(key)) return false;
  if (SHARED.includes(key)) return true;
  if (!KNOWN.includes(key)) return true; // compteurs et indicateurs internes de l'application
  return (WRITE[role] || []).includes(key);
}
module.exports = { canWrite, WRITE, KNOWN, SHARED, DIRECTION_ONLY };
