import { getToken } from './session.ts';

export const send = (token: string, method: string, path: string, body?: unknown, signal?: AbortSignal) => fetch(`/api/${path}`, {
  method,
  headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
  body: body === undefined ? undefined : JSON.stringify(body),
  signal,
});

/** Sends with a current token. Throws a SessionError when nobody is signed in, and another error without a connection. */
export async function signedRequest(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const res = await send(await getToken(), method, path, body, signal);
  return res.status === 401 ? send(await getToken(true), method, path, body, signal) : res;
}
