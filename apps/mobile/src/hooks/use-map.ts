/**
 * LIVE merchant map from the SideQuest API. Pins for the visible area only (light), full detail
 * only when a pin is opened. Refreshed every minute, so a merchant's edit or a suspension reaches
 * the map at the next refresh. The endpoints are public: signed-out players see real merchants too.
 */
import type { components } from '@sidequest/shared/api';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';

export type MapPin = components['schemas']['MapPin'];
export type MapPlace = components['schemas']['MapPlace'];
export type Bbox = [west: number, south: number, east: number, north: number];

/** The API refuses areas larger than this (degrees²); zoomed far out we show nothing new. */
const MAX_AREA = 25;

/** Rounds the area outward to ~1 km so small pans reuse the cached response. */
function roundBbox([w, s, e, n]: Bbox): Bbox {
  const f = 100;
  return [Math.floor(w * f) / f, Math.floor(s * f) / f, Math.ceil(e * f) / f, Math.ceil(n * f) / f];
}

export function useMapPins(bbox: Bbox | undefined, types: string[] = []) {
  const area = bbox ? (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) : Infinity;
  const key = bbox ? roundBbox(bbox) : undefined;
  return useQuery({
    queryKey: ['map-pins', key?.join(','), types.join(',')],
    enabled: !!key && area <= MAX_AREA,
    staleTime: 60_000,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/map/pins', {
        params: { query: { bbox: key!.join(','), ...(types.length ? { types: types.join(',') } : {}) } },
      });
      if (!response.ok || !data) throw new Error((error as { message?: string } | undefined)?.message ?? `Map request failed (${response.status})`);
      return data;
    },
  });
}

export function useMapPlace(id: string | undefined) {
  return useQuery({
    queryKey: ['map-place', id],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, response } = await api.GET('/v1/map/places/{id}', { params: { path: { id: id! } } });
      if (!response.ok || !data) throw new Error(response.status === 404 ? 'This place is no longer on the map.' : 'Could not load this place.');
      return data;
    },
  });
}
