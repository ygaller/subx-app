export type Access = 'ok' | 'signed-out' | 'bot-check' | 'unavailable';

export function classifyAccess(res: Response): Access {
  if (res.headers.get('cf-mitigated') === 'challenge') return 'bot-check';
  if (res.ok) return 'ok';
  if (res.status === 401) return 'signed-out';
  return 'unavailable';
}
