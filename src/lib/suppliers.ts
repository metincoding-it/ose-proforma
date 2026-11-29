import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { Supplier } from '../../shared/types';

// Tedarikçi listesi küçük ve nadiren değişir: modül düzeyinde önbelleklenir
let cache: Supplier[] | null = null;
let inflight: Promise<Supplier[]> | null = null;
const listeners = new Set<(s: Supplier[]) => void>();

export function loadSuppliers(force = false): Promise<Supplier[]> {
  if (cache && !force) return Promise.resolve(cache);
  if (inflight && !force) return inflight;
  inflight = api
    .get<{ suppliers: Supplier[] }>('/purchasing/suppliers')
    .then((r) => {
      cache = r.suppliers;
      listeners.forEach((l) => l(r.suppliers));
      return r.suppliers;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useSuppliers(enabled = true) {
  const [list, setList] = useState<Supplier[]>(cache || []);
  useEffect(() => {
    if (!enabled) return;
    listeners.add(setList);
    loadSuppliers().catch(() => null);
    return () => {
      listeners.delete(setList);
    };
  }, [enabled]);
  const reload = useCallback(() => loadSuppliers(true), []);
  return { suppliers: list, reload };
}
