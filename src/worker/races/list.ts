import type { FoundRace, RaceList, RaceSource } from '../../shared/api.ts';
import { parseRundida, RUNDIDA } from './rundida.ts';
import { parseRunpanel, RUNPANEL } from './runpanel.ts';

const FRESH = 86_400_000;
const RETRY = 3_600_000;
const TIMEOUT = 10_000;

/** Fewer races than `least` means that the site changed, not that there are no races. */
const SOURCES: Record<RaceSource, { url: string; parse: (body: unknown) => FoundRace[]; least: number }> = {
  runpanel: { url: RUNPANEL, parse: parseRunpanel, least: 10 },
  rundida: { url: RUNDIDA, parse: parseRundida, least: 40 },
};

interface Copy { races: FoundRace[]; at: number | null; tried: number }
type Storage = Pick<DurableObjectStorage, 'get' | 'put'>;

async function load(source: RaceSource, storage: Storage, fetcher: typeof fetch, now: number): Promise<Copy> {
  const { url, parse, least } = SOURCES[source];
  const saved = (await storage.get<Copy>(`races:${source}`)) ?? { races: [], at: null, tried: 0 };
  if ((saved.at && now - saved.at < FRESH) || now - saved.tried < RETRY) return saved;
  let races: FoundRace[] = [];
  try {
    // The same request for everyone. It says nothing about who is searching.
    const res = await fetcher(url, { headers: { accept: 'application/json', 'user-agent': 'race-list/1.0' }, signal: AbortSignal.timeout(TIMEOUT) });
    if (res.ok) races = parse(await res.json());
    else await res.body?.cancel();
  } catch { /* keep the old copy */ }
  const copy = races.length >= least ? { races, at: now, tried: now } : { ...saved, tried: now };
  await storage.put(`races:${source}`, copy);
  return copy;
}

/** Upcoming races from both sites, from copies that are renewed at most once a day. */
export async function raceList(storage: Storage, fetcher: typeof fetch, now: number): Promise<RaceList> {
  const [runpanel, rundida] = await Promise.all([load('runpanel', storage, fetcher, now), load('rundida', storage, fetcher, now)]);
  return { races: [...runpanel.races, ...rundida.races], updated: { runpanel: runpanel.at, rundida: rundida.at } };
}
