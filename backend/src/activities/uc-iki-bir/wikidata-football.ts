import { ClubInfo, CommonPlayer } from './uc-iki-bir.types';

const UA = 'DemirkiranCAFE/1.3 (https://github.com/Dmrkrn/demirkiranCAFE)';
const pairCache = new Map<string, CommonPlayer[]>();

function pairKey(a: string, b: string): string {
    return [a, b].sort().join(':');
}

function isRawQid(label: string): boolean {
    return /^Q\d+$/i.test(label.trim());
}

export async function fetchCommonPlayers(
    qidA: string,
    qidB: string,
): Promise<{ ok: boolean; players: CommonPlayer[] }> {
    const key = pairKey(qidA, qidB);
    const cached = pairCache.get(key);
    if (cached) return { ok: true, players: cached };

    const sparql = `
SELECT DISTINCT ?player ?playerLabel ?altLabel WHERE {
  ?player wdt:P54 wd:${qidA} ;
          wdt:P54 wd:${qidB} ;
          wdt:P106 wd:Q937857 .
  SERVICE wikibase:label {
    bd:serviceParam wikibase:language "tr,en,es,pt,fr,de,it".
    ?player rdfs:label ?playerLabel ;
            skos:altLabel ?altLabel .
  }
}
LIMIT 300`;

    try {
        const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
        const res = await fetch(url, {
            headers: {
                Accept: 'application/sparql-results+json',
                'User-Agent': UA,
            },
            signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return { ok: false, players: [] };
        const json = (await res.json()) as {
            results?: { bindings?: Array<{ player?: { value: string }; playerLabel?: { value: string }; altLabel?: { value: string } }> };
        };
        const bindings = json.results?.bindings || [];
        const byQid = new Map<string, CommonPlayer>();

        for (const row of bindings) {
            const uri = row.player?.value || '';
            const qid = uri.split('/').pop() || '';
            const label = row.playerLabel?.value || '';
            if (!qid || !label || isRawQid(label)) continue;

            let existing = byQid.get(qid);
            if (!existing) {
                existing = { qid, name: label, aliases: [] };
                byQid.set(qid, existing);
            }
            const altRaw = row.altLabel?.value || '';
            if (altRaw) {
                for (const part of altRaw.split(',')) {
                    const clean = part.trim();
                    if (clean && clean !== existing.name && !isRawQid(clean) && !existing.aliases.includes(clean)) {
                        existing.aliases.push(clean);
                    }
                }
            }
        }

        const players = Array.from(byQid.values());
        pairCache.set(key, players);
        return { ok: true, players };
    } catch {
        return { ok: false, players: [] };
    }
}

async function searchEntities(query: string, lang: string): Promise<string[]> {
    const url = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(query)}&language=${lang}&uselang=${lang}&type=item&limit=5&format=json`;
    const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { search?: Array<{ id: string }> };
    return (data.search || []).map((s) => s.id).filter(Boolean);
}

export async function verifyPlayerPlayedForBoth(
    rawName: string,
    qidA: string,
    qidB: string,
): Promise<CommonPlayer | null> {
    const q = rawName.trim();
    if (q.length < 3) return null;
    try {
        let ids = await searchEntities(q, 'tr');
        if (ids.length === 0) ids = await searchEntities(q, 'en');
        if (ids.length === 0) return null;

        const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims|labels&languages=tr|en&format=json`;
        const res = await fetch(entUrl, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(3500),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
            entities?: Record<
                string,
                {
                    labels?: Record<string, { value: string }>;
                    claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>>;
                }
            >;
        };
        const entities = data.entities || {};
        for (const id of ids) {
            const ent = entities[id];
            const teams = new Set<string>();
            for (const st of ent?.claims?.P54 || []) {
                const tid = st.mainsnak?.datavalue?.value?.id;
                if (tid) teams.add(tid);
            }
            if (teams.has(qidA) && teams.has(qidB)) {
                const label = ent?.labels?.tr?.value || ent?.labels?.en?.value || q;
                return { qid: id, name: label, aliases: [] };
            }
        }
        return null;
    } catch {
        return null;
    }
}

export async function searchClubFallback(rawName: string): Promise<ClubInfo | null> {
    const q = rawName.trim();
    if (q.length < 3) return null;
    try {
        let ids = await searchEntities(q, 'tr');
        if (ids.length === 0) ids = await searchEntities(q, 'en');
        if (ids.length === 0) return null;

        const entUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims|labels&languages=tr|en&format=json`;
        const res = await fetch(entUrl, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(3500),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
            entities?: Record<
                string,
                {
                    labels?: Record<string, { value: string }>;
                    claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: { id?: string } } } }>>;
                }
            >;
        };
        const entities = data.entities || {};
        for (const id of ids) {
            const ent = entities[id];
            const p31 = new Set<string>();
            for (const st of ent?.claims?.P31 || []) {
                const cid = st.mainsnak?.datavalue?.value?.id;
                if (cid) p31.add(cid);
            }
            if (p31.has('Q476028') || p31.has('Q847017')) {
                const label = ent?.labels?.tr?.value || ent?.labels?.en?.value || q;
                if (isRawQid(label)) continue;
                return {
                    qid: id,
                    name: label,
                    shortName: label.slice(0, 3).toUpperCase(),
                    country: 'WD',
                    colors: ['#0f766e', '#1e293b'],
                    aliases: [q],
                };
            }
        }
        return null;
    } catch {
        return null;
    }
}
