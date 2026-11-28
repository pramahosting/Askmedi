import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from 'react';
import { api } from './api';

export type User = { id: number; email: string; name: string; role: 'user' | 'owner' | 'admin'; emailVerified: boolean; twoFactor: boolean; phone?: string };
export type Field = { key: string; label: string; kind: string; group?: string; columns?: [string, string][]; private?: boolean };
export type TypeMeta = { label: string; plural: string; code: string; person: boolean; blurb: string; ratings: [string, string][]; fields: Field[] };
export type Meta = {
  types: Record<string, TypeMeta>;
  specialties: { id: number; name: string; group_types: string[] }[];
  conditions: { id: number; name: string; kind: 'P' | 'C' }[];
  lookups: Record<string, { value: string; label: string }[]>;
  plans: Record<string, { label: string; price: number; months: number; features: string[] }>;
  ai: { available: boolean };
  payments: { paypal: boolean; mode: string };
  site: { name: string; tagline: string; currency: string; tileUrl: string; supportEmail: string };
};

type Ctx = {
  user: User | null; setUser: (u: User | null) => void; meta: Meta | null; reloadMeta: () => void; ready: boolean;
  toast: (m: string, kind?: 'ok' | 'err') => void;
};
const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [ready, setReady] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; m: string; kind: string }[]>([]);
  const reloadMeta = useCallback(() => { api.get('/meta').then(setMeta).catch(() => {}); }, []);
  useEffect(() => {
    Promise.all([
      api.get('/auth/me').then((r) => setUser(r.user)).catch(() => {}),
      api.get('/meta').then(setMeta).catch(() => {}),
    ]).finally(() => setReady(true));
  }, []);
  const toast = useCallback((m: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, m, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <AppCtx.Provider value={{ user, setUser, meta, reloadMeta, ready, toast }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.m}</div>)}
      </div>
    </AppCtx.Provider>
  );
}

export function typeLabel(meta: Meta | null, type: string) { return meta?.types[type]?.label || type; }
export function money(meta: Meta | null, n: number) {
  try {
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency: meta?.site.currency || 'AUD', maximumFractionDigits: 0 }).format(n);
  } catch { return `$${n}`; }
}
export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
