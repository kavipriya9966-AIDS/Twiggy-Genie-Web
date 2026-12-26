import type { Restaurant } from '../../shared/types';

export interface Coordinates {
  lat: number;
  lng: number;
}

export const CITY_CENTERS: Record<string, Coordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const CITY_DEFAULT_ADDRESSES: Record<string, string> = {
  Bengaluru: '12th Main, Indiranagar, Bengaluru 560038',
  Mumbai: 'Pali Hill, Bandra West, Mumbai 400050',
  Delhi: 'Khan Market, New Delhi 110003',
  Hyderabad: 'Road No. 36, Jubilee Hills, Hyderabad 500033',
  Chennai: 'Khader Nawaz Khan Rd, Nungambakkam, Chennai 600006',
  Pune: 'Lane 6, Koregaon Park, Pune 411001',
};

export function getCityCenter(city: string): Coordinates {
  return CITY_CENTERS[city] ?? CITY_CENTERS.Bengaluru;
}

export function getDefaultAddress(city: string): string {
  return CITY_DEFAULT_ADDRESSES[city] ?? CITY_DEFAULT_ADDRESSES.Bengaluru;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(R * c * 100) / 100;
}

/**
 * Delivery ETA = prep_minutes + distance-based travel time.
 * Assumes urban scooter average speed ~24 km/h (2.5 min/km) plus 4 min pickup/handoff.
 * Capped for sane city-radius estimates when user is outside a restaurant's metro.
 */
export function computeEta(
  restaurant: Pick<Restaurant, 'lat' | 'lng'>,
  prepMinutes: number,
  userCoords: Coordinates
): {
  distance_km: number;
  prep_minutes: number;
  travel_minutes: number;
  eta_minutes: number;
} {
  const distanceKm = haversineKm(
    { lat: restaurant.lat, lng: restaurant.lng },
    userCoords
  );
  // 2.2 min per km (~27 km/h) + 4 min rider pickup/handoff buffer
  const rawTravel = Math.ceil(distanceKm * 2.2 + 4);
  const travelMinutes = Math.max(5, Math.min(rawTravel, 65));
  const cleanPrep = Math.max(1, Math.round(prepMinutes));
  return {
    distance_km: distanceKm,
    prep_minutes: cleanPrep,
    travel_minutes: travelMinutes,
    eta_minutes: cleanPrep + travelMinutes,
  };
}
