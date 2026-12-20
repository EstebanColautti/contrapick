export type Cluster = 'americas' | 'europe' | 'asia' | 'sea';
export const PLATFORMS: Record<Cluster, string[]> = {
  americas: ['na1', 'br1', 'la1', 'la2'],
  europe: ['euw1', 'eun1', 'tr1', 'ru', 'me1'],
  asia: ['kr', 'jp1'],
  sea: ['oc1', 'sg2', 'tw2', 'vn2'],
};
export const host = (routing: string) => `${routing}.api.riotgames.com`;
