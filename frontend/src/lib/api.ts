import type { RouteRequest, RouteResult } from '../types';

export interface Health {
  status: string;
  orsKeySet: boolean;
}

export async function fetchHealth(): Promise<Health> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Server is not responding.');
  return (await res.json()) as Health;
}

export async function fetchRoutes(params: RouteRequest): Promise<RouteResult[]> {
  let res: Response;
  try {
    res = await fetch('/api/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Could not reach the server. Please check your connection and try again.');
  }
  let data: { routes?: RouteResult[]; error?: string } = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok || !data.routes) throw new Error(data.error ?? 'Something went wrong. Please try again.');
  return data.routes;
}
