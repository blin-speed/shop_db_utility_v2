let reauthHandler = null;

export function registerReauthHandler(fn) {
  reauthHandler = fn;
  return () => {
    if (reauthHandler === fn) reauthHandler = null;
  };
}

export class ApiError extends Error {
  constructor({ status = 0, code = 'ERROR', detail = 'Something went wrong.' }) {
    super(detail);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export async function apiFetch(path, options = {}, _replayed = false) {
  const { body, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders || {});
  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response;
  try {
    response = await fetch(path, {
      ...rest,
      headers,
      credentials: 'include',
      body: body !== undefined && typeof body !== 'string' ? JSON.stringify(body) : body,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw err;
    }
    window.dispatchEvent(new CustomEvent('tailor:offline'));
    throw new ApiError({
      status: 0,
      code: 'OFFLINE',
      detail: 'Could not reach the server. Check your connection and try again.',
    });
  }

  window.dispatchEvent(new CustomEvent('tailor:online'));

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  }

  if (response.status === 401 && !path.startsWith('/api/auth/')) {
    window.dispatchEvent(new CustomEvent('tailor:session-expired'));
    throw new ApiError({
      status: 401,
      code: data?.code || 'UNAUTHORIZED',
      detail: data?.detail || 'You were signed out for safety. Sign in again to keep working.',
    });
  }

  if (response.status === 403 && data?.code === 'REAUTH_REQUIRED' && !_replayed) {
    if (!reauthHandler) {
      throw new ApiError({
        status: 403,
        code: 'REAUTH_REQUIRED',
        detail: data?.detail || 'Unlock with your passkey to continue.',
      });
    }
    const unlocked = await reauthHandler();
    if (!unlocked) {
      throw new ApiError({
        status: 403,
        code: 'REAUTH_CANCELLED',
        detail: 'Unlock cancelled.',
      });
    }
    return apiFetch(path, options, true);
  }

  if (!response.ok) {
    throw new ApiError({
      status: response.status,
      code: data?.code || 'REQUEST_FAILED',
      detail: data?.detail || 'Could not complete that request.',
    });
  }

  return data;
}
