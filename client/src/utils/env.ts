export const isStaticEnv = typeof window !== 'undefined' && (
  window.location.hostname === 'alejandroperezitsur.github.io' ||
  (['localhost', '127.0.0.1'].includes(window.location.hostname) && window.location.port === '4173')
);

export const getApiUrl = (path: string) => {
  const base = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
};
