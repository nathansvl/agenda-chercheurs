// État de l'instance (07/12/2026, lenteur de /agenda) : vrai une fois les événements chargés et préparés par tri.ts.
// Module minuscule, pour que le middleware le lise sans charger le tri.
// 21/12/2026 : demarrage = préparation lancée à la naissance de l'instance (src/lib/demarrage.ts), âges en ms.
export const etatInstance: { agendaPret: boolean; demarrage: { lance: number; fini: number | null } | null } = { agendaPret: false, demarrage: null };
