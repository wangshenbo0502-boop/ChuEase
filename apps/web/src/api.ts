import type { Identity } from './model'

let csrf = ''
export const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}
export function uniqueKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  key = uniqueKey(),
): Promise<T> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') {
    headers['Idempotency-Key'] = key
    if (csrf) headers['X-CSRF-Token'] = csrf
    if (body !== undefined) headers['Content-Type'] = 'application/json'
  }
  const res = await fetch('/v1' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    keepalive: method !== 'GET',
  })
  const data = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.message || '请求未完成，请稍后再试', data?.code)
  if (data?.csrf_token) csrf = data.csrf_token
  return data
}

export async function identify() {
  try {
    return await request<Identity>('/me')
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    const mobile = matchMedia('(max-width: 760px)').matches
    const mode = new URLSearchParams(location.search).get('mode') === 'demo' ? 'demo' : 'real'
    return request<Identity>('/devices', 'POST', {
      type: mobile ? 'mobile_web' : 'pc_web',
      name: mobile ? '手机浏览器' : '桌面浏览器',
      profile_mode: mode,
    })
  }
}

export function describe(error: unknown) {
  return error instanceof ApiError ? error.message : '暂时无法连接服务，请检查网络后重试。'
}
