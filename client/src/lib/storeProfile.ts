import { useCallback, useEffect, useState } from 'react';
import { useUserStore } from '../store/userStore';
import { api } from './api';

export interface StoreProfile {
  businessName: string;
  subtitle: string;
  logo: string;
  rfc: string;
  address: string;
  phone: string;
  email: string;
  footer: string;
  width: 58 | 80;
}

const PROFILE_CACHE_PREFIX = 'pos_store_profile_cache_v1_';

function fallbackProfile(businessName = ''): StoreProfile {
  return {
    businessName: businessName || 'Punto de Venta',
    subtitle: '', logo: '', rfc: '', address: '', phone: '', email: '',
    footer: '', width: 80,
  };
}

function normalizeProfile(value: Partial<StoreProfile> | null | undefined, fallbackName: string): StoreProfile {
  const fallback = fallbackProfile(fallbackName);
  return {
    businessName: typeof value?.businessName === 'string' && value.businessName.trim() ? value.businessName.trim() : fallback.businessName,
    subtitle: typeof value?.subtitle === 'string' ? value.subtitle : '',
    logo: typeof value?.logo === 'string' ? value.logo : '',
    rfc: typeof value?.rfc === 'string' ? value.rfc : '',
    address: typeof value?.address === 'string' ? value.address : '',
    phone: typeof value?.phone === 'string' ? value.phone : '',
    email: typeof value?.email === 'string' ? value.email : '',
    footer: typeof value?.footer === 'string' ? value.footer : '',
    width: value?.width === 58 ? 58 : 80,
  };
}

export function profileCacheKey(storeId: number | string) {
  return PROFILE_CACHE_PREFIX + String(storeId);
}

export function useStoreProfile() {
  const user = useUserStore((state) => state.user);
  const storeId = user?.storeId;
  const storeName = user?.storeName || '';
  const [profile, setProfile] = useState<StoreProfile>(() => fallbackProfile(storeName));

  const refresh = useCallback(async () => {
    if (!storeId) {
      setProfile(fallbackProfile(storeName));
      return;
    }
    try {
      const result = await api(`/store/profile?store_id=${encodeURIComponent(String(storeId))}`);
      const next = normalizeProfile(result, storeName);
      setProfile(next);
      try { localStorage.setItem(profileCacheKey(storeId), JSON.stringify(next)); } catch { /* Profile stays in memory. */ }
    } catch {
      try {
        const cached = localStorage.getItem(profileCacheKey(storeId));
        if (cached) {
          setProfile(normalizeProfile(JSON.parse(cached), storeName));
          return;
        }
      } catch { /* Use the store name from the signed-in session. */ }
      setProfile(fallbackProfile(storeName));
    }
  }, [storeId, storeName]);

  useEffect(() => {
    setProfile(fallbackProfile(storeName));
    void refresh();
    const onUpdate = () => { void refresh(); };
    const onOnline = () => { void refresh(); };
    const onStorage = (event: StorageEvent) => {
      if (!storeId || event.key !== profileCacheKey(storeId) || !event.newValue) return;
      try { setProfile(normalizeProfile(JSON.parse(event.newValue), storeName)); } catch { void refresh(); }
    };
    window.addEventListener('store-profile-updated', onUpdate);
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('store-profile-updated', onUpdate);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh, storeId, storeName]);

  return { profile, refresh };
}
