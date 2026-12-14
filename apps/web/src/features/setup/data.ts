import {
  locationListSchema,
  locationSchema,
  skuListSchema,
  skuSchema,
  zoneListSchema,
  type LocationType,
} from '@wms/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';

/** Every query of one warehouse lives under this key; commands refresh it after success. */
export const warehouseKey = (warehouseId: string) => ['warehouses', warehouseId] as const;
export const warehousePath = (warehouseId: string) => `/api/v1/warehouses/${warehouseId}`;

/** Query string from the defined, non-empty values. */
export function queryString(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export function useZones(warehouseId: string) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'zones'],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/zones`, { schema: zoneListSchema }),
  });
}

export interface LocationFilters {
  zoneId?: string;
  type?: LocationType;
  active?: boolean;
  q?: string;
  limit: number;
  offset: number;
}

export function useLocations(warehouseId: string, filters: LocationFilters) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'locations', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/locations${queryString({ ...filters })}`, { schema: locationListSchema }),
    placeholderData: keepPreviousData,
  });
}

export function useLocationDetail(warehouseId: string, locationId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'location', locationId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/locations/${locationId}`, { schema: locationSchema }),
    enabled: Boolean(locationId),
  });
}

export interface SkuFilters {
  active?: boolean;
  q?: string;
  limit: number;
  offset: number;
}

export function useSkus(warehouseId: string, filters: SkuFilters) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'skus', filters],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/skus${queryString({ ...filters })}`, { schema: skuListSchema }),
    placeholderData: keepPreviousData,
  });
}

export function useSkuDetail(warehouseId: string, skuId: string | undefined) {
  return useQuery({
    queryKey: [...warehouseKey(warehouseId), 'sku', skuId],
    queryFn: () => apiRequest(`${warehousePath(warehouseId)}/skus/${skuId}`, { schema: skuSchema }),
    enabled: Boolean(skuId),
  });
}

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  RECEIVING: 'Receiving',
  QC: 'Quality check',
  STORAGE: 'Storage',
  PACKING: 'Packing',
  STAGING: 'Staging',
  QUARANTINE: 'Quarantine',
};
