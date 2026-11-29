import type { RequestOptions } from '../types.js'
import { InvalidRequestError, NiceApiError } from '../errors.js'

function timeoutError(ms: number): Error {
  const error = new Error(`Download timed out after ${ms} ms`)
  error.name = 'TimeoutError'
  return error
}

/** An error `classify` reads as ABORTED (or TIMEOUT for a TimeoutError reason), keeping the caller's reason as `cause`. */
function abortError(reason: unknown): Error {
  if (reason instanceof Error && reason.name === 'TimeoutError') return reason
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : 'Download was aborted'
  const error = new Error(message, { cause: reason })
  error.name = 'AbortError'
  return error
}

/**
 * Parses the file URL and refuses anything but https without user info. The
 * URL is never echoed in the error, because a presigned URL carries its
 * signature in the query string.
 */
function checkFileUrl(url: string): URL {
  let resource: URL
  try {
    resource = new URL(url)
  } catch {
    throw new InvalidRequestError('The extract file URL is not a valid URL')
  }
  if (resource.protocol !== 'https:')
    throw new InvalidRequestError(
      `Refusing to download the extract file over '${resource.protocol}'; expected 'https:'`
    )
  if (resource.username !== '' || resource.password !== '')
    throw new InvalidRequestError(
      'Refusing to download the extract file from a URL with user info'
    )
  return resource
}

/**
 * Fetches a file NICE links to (a presigned storage URL) as text. Departure from API-client §2:
 * the URL may be on another origin, so no credential or token is sent with it, and it must be https.
 * Throws InvalidRequestError for a non-https URL or one with user info, NiceApiError for non-2xx,
 * TimeoutError / AbortError as execute does. Internal.
 */
export async function download(
  url: string,
  request: RequestOptions,
  timeoutMs: number
): Promise<string> {
  const resource = checkFileUrl(url)
  const { signal } = request

  if (signal?.aborted) throw abortError(signal.reason)

  const controller = new AbortController()
  let timedOut = false
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    // Departure from API-client §2 (project decision): the file URL is a
    // presigned storage URL that may be on another origin than baseUrl. It is
    // fetched anyway, but only over https, and with no credential: no
    // Authorization header, no token and `credentials: 'omit'`. The URL's own
    // signature is what grants access.
    const response = await fetch(resource, {
      method: 'GET',
      credentials: 'omit',
      signal: controller.signal,
    })
    // The timeout keeps running until the whole body is read.
    const text = await response.text()
    if (response.ok) return text
    throw new NiceApiError(
      response.status,
      text.length > 0 ? text : response.statusText,
      response.headers.get('retry-after')
    )
  } catch (error) {
    if (controller.signal.aborted) {
      if (timedOut) throw timeoutError(timeoutMs)
      throw abortError(signal?.reason)
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
