import type { ComponentType } from 'react';
import type { MapId } from '@/lib/game/config';
import type { Quality } from '@/store/settings';
import NeoTokyo, { NEO_TOKYO_LAYOUT } from './NeoTokyo';
import Kepler, { KEPLER_LAYOUT } from './Kepler';
import Desert, { DESERT_LAYOUT } from './Desert';
import Core, { CORE_LAYOUT } from './Core';
import Europa, { EUROPA_LAYOUT } from './Europa';
import Abyssal, { ABYSSAL_LAYOUT } from './Abyssal';
import Shipyard, { SHIPYARD_LAYOUT } from './Shipyard';
import Arctic, { ARCTIC_LAYOUT } from './Arctic';
import type { MapLayout } from './types';

export interface MapEntry { Component: ComponentType<{ quality: Quality }>; layout: MapLayout }

/** Registre des maps jouables. */
export const MAP_REGISTRY: Record<MapId, MapEntry> = {
  neo_tokyo: { Component: NeoTokyo, layout: NEO_TOKYO_LAYOUT },
  kepler_station: { Component: Kepler, layout: KEPLER_LAYOUT },
  silica_desert: { Component: Desert, layout: DESERT_LAYOUT },
  the_core: { Component: Core, layout: CORE_LAYOUT },
  europa_gardens: { Component: Europa, layout: EUROPA_LAYOUT },
  abyssal_station: { Component: Abyssal, layout: ABYSSAL_LAYOUT },
  orbital_shipyard: { Component: Shipyard, layout: SHIPYARD_LAYOUT },
  arctic_fortress: { Component: Arctic, layout: ARCTIC_LAYOUT },
};

export function getMap(id: MapId | string | null): MapEntry & { id: MapId } {
  const key = (id && id in MAP_REGISTRY ? id : 'neo_tokyo') as MapId;
  return { id: key, ...MAP_REGISTRY[key] };
}
