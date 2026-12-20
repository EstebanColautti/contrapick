import { ROLES, type Meta, type Role, type RoleData } from '../shared/types';

export class NoDataError extends Error {}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const byRole = (v: unknown): boolean => isObject(v) && ROLES.every((role) => isObject(v[role]));

const isMeta = (v: Json): boolean =>
  typeof v.games === 'number' && v.games > 0 && typeof v.off_role === 'number'
  && [v.generated, v.patch, v.ddragon].every((s) => typeof s === 'string')
  && isObject(v.champions) && isObject(v.ban) && isObject(v.jungle) && byRole(v.pick) && byRole(v.games_in_role);

const isRoleData = (v: Json): boolean => [v.base, v.lane, v.vs, v.syn].every(isObject);

async function request(file: string, isValid: (v: Json) => boolean): Promise<unknown> {
  let body: unknown;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
    if (res.ok) body = await res.json();
  } catch (cause) {
    throw new NoDataError(file, { cause });
  }
  if (!isObject(body) || !isValid(body)) throw new NoDataError(file);
  return body;
}

const cache = new Map<string, Promise<unknown>>();

function load(file: string, isValid: (v: Json) => boolean): Promise<unknown> {
  let pending = cache.get(file);
  if (!pending) {
    pending = request(file, isValid);
    cache.set(file, pending);
    pending.catch(() => cache.delete(file)); // así se puede reintentar
  }
  return pending;
}

export async function loadMeta(): Promise<Meta> {
  return await load('meta.json', isMeta) as Meta;
}

export async function loadRole(role: Role): Promise<RoleData> {
  return await load(`role-${role}.json`, isRoleData) as RoleData;
}
