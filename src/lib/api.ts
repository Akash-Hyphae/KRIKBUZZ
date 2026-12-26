export class ApiError extends Error {
  status: number;
  retryAfterMs?: number;
  category?: string;

  constructor(message: string, status: number, extra?: { retryAfterMs?: number; category?: string }) {
    super(message);
    this.status = status;
    this.retryAfterMs = extra?.retryAfterMs;
    this.category = extra?.category;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, {
      retryAfterMs: data?.retryAfterMs,
      category: data?.category,
    });
  }
  return data as T;
}
