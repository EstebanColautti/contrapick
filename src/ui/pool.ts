import { ROLES, type ChampId, type Role } from '../shared/types';

export type Pool = Record<Role, ChampId[]>;

const POOL_KEY = 'contrapick.pool';
const USE_KEY = 'contrapick.usePool';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento, el pool dura lo que dure la página.
  }
}

const isIdList = (v: unknown): v is ChampId[] => Array.isArray(v) && v.every((id) => typeof id === 'string');

const byRole = (ids: (role: Role) => ChampId[]): Pool =>
  Object.fromEntries(ROLES.map((role) => [role, ids(role)])) as Pool;

export function loadPool(): Pool {
  let saved: Partial<Record<Role, unknown>> | null = null;
  try {
    saved = JSON.parse(read(POOL_KEY) ?? 'null');
  } catch {
    // Un JSON roto cuenta como vacío.
  }
  const valid = ROLES.every((role) => isIdList(saved?.[role]));
  return byRole((role) => (valid ? [...new Set(saved![role] as ChampId[])] : []));
}

export function savePool(p: Pool): void {
  write(POOL_KEY, JSON.stringify(p));
}

export const isEmptyPool = (p: Pool): boolean => ROLES.every((role) => p[role].length === 0);

export const loadUsePool = (): boolean => read(USE_KEY) === 'true';

export function saveUsePool(on: boolean): void {
  write(USE_KEY, String(on));
}
