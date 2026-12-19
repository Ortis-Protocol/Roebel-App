/**
 * Rollout gate for the map's 3D town plate. The `map_3d_town` setting must hold a valid
 * placement (lib/map/town3d); on the production update channel `map_3d_town_production`
 * must ALSO be 'true'. Anything missing = the map has no 2D/3D switch. Same truth table as
 * `credentialsAllowed` (lib/credreg/gate.ts).
 */
import * as Updates from 'expo-updates';
import { fetchTown3d, fetchTown3dProduction } from '@/lib/supabase-app-settings';
import type { Town3d } from './town3d';

export function town3dAllowed(p: {
  productionFlag: boolean;
  channel: string | null | undefined;
  dev: boolean;
}): boolean {
  if (p.dev) return true;
  if (!p.channel) return false;
  if (p.channel !== 'production') return true;
  return p.productionFlag;
}

/** The plate to offer on this build, or null. Never throws. */
export async function loadTown3d(): Promise<Town3d | null> {
  let channel: string | null = null;
  try {
    channel = Updates.channel ?? null;
  } catch {
    channel = null;
  }
  const dev = typeof __DEV__ !== 'undefined' && __DEV__;
  const [town, productionFlag] = await Promise.all([
    fetchTown3d().catch(() => null),
    channel === 'production' ? fetchTown3dProduction().catch(() => false) : Promise.resolve(false),
  ]);
  return town && town3dAllowed({ productionFlag, channel, dev }) ? town : null;
}
