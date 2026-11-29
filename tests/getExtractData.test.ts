import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNiceConnection } from '../src/index.js'
import type { RouteHandler } from './test-utils.js'
import {
  BASE_URL,
  JOB_ID,
  connectionOptions,
  json,
  statusBody,
  stubFetch,
  text,
  tokenBody,
} from './test-utils.js'

/** A presigned storage URL on another origin than the API host. */
const STORAGE_URL = 'https://files.storage.example/extract.csv?sig=x'

const START_ROUTE = 'POST /data-extraction/v1/jobs'
const STATUS_ROUTE = `GET /data-extraction/v1/jobs/${JOB_ID}`

const extractOptions = {
  entityName: 'contacts',
  version: '4',
  startDate: '2026-11-01T00:00:00Z',
  endDate: '2026-11-02T00:00:00Z',
}

/**
 * Routes the token, start and status calls, plus the file download at
 * `STORAGE_URL` (or whatever `url` the status reports).
 */
function stubExtract(
  download: RouteHandler,
  status: unknown = statusBody('SUCCEEDED', { url: STORAGE_URL }),
  fileUrl = STORAGE_URL
) {
  return stubFetch({
    'POST /auth/token': () => json(tokenBody('token-1')),
    [START_ROUTE]: () => json(JOB_ID),
    [STATUS_ROUTE]: () => json(status),
    [fileUrl]: download,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('getExtractData', () => {
  it('returns the file text, fetched from the status URL with no credentials', async () => {
    const { calls } = stubExtract(() => text('id,name\n1,Ada\n'))

    const res =
      await createNiceConnection(connectionOptions()).getExtractData(
        extractOptions
      )

    expect(res).toStrictEqual({ success: true, data: 'id,name\n1,Ada\n' })
    const fileCalls = calls.filter((call) => !call.url.startsWith(BASE_URL))
    expect(fileCalls).toHaveLength(1)
    const [file] = fileCalls
    expect(file.url).toBe(STORAGE_URL)
    expect(file.method).toBe('GET')
    expect(file.headers.get('authorization')).toBeNull()
    expect(file.body).toBeUndefined()
    // The API calls did carry the token, so its absence above is deliberate.
    const status = calls.find((call) =>
      call.url.startsWith(`${BASE_URL}/data-extraction/v1/jobs/`)
    )
    expect(status?.headers.get('authorization')).toBe('Bearer token-1')
  })

  it.each([
    ['an http URL', 'http://files.storage.example/extract.csv?sig=x'],
    [
      'a URL with user info',
      'https://user:pw@files.storage.example/extract.csv',
    ],
    ['a string that is not a URL', 'not a url'],
  ])('refuses %s with INVALID_REQUEST and never fetches it', async (_, url) => {
    const { calls } = stubExtract(
      () => text('should not be fetched'),
      statusBody('SUCCEEDED', { url }),
      STORAGE_URL
    )

    const res =
      await createNiceConnection(connectionOptions()).getExtractData(
        extractOptions
      )

    expect(res).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect(res.success ? '' : res.error).toMatch(/^Error in getExtractData: /)
    expect(calls.every((call) => call.url.startsWith(`${BASE_URL}/`))).toBe(
      true
    )
    expect(
      calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)
    ).toStrictEqual(['POST /auth/token', START_ROUTE, STATUS_ROUTE])
  })

  it('returns an empty file as success with empty data', async () => {
    stubExtract(() => text(''))

    const res =
      await createNiceConnection(connectionOptions()).getExtractData(
        extractOptions
      )

    expect(res).toStrictEqual({ success: true, data: '' })
  })

  it('maps a 403 on the download to AUTH with the status', async () => {
    stubExtract(() => text('Signature expired', { status: 403 }))

    const res =
      await createNiceConnection(connectionOptions()).getExtractData(
        extractOptions
      )

    expect(res).toMatchObject({
      success: false,
      code: 'AUTH',
      status: 403,
      error: 'Error in getExtractData: HTTP 403: Signature expired',
    })
  })

  it('times out a download that never completes', async () => {
    stubExtract(() => new Promise<Response>(() => {}))

    const res = await createNiceConnection(connectionOptions()).getExtractData({
      ...extractOptions,
      timeout: 50,
    })

    expect(res).toMatchObject({ success: false, code: 'TIMEOUT' })
  })

  it('returns JOB_FAILED for a failed job and attempts no download', async () => {
    const { calls } = stubExtract(
      () => text('should not be fetched'),
      statusBody('FAILED', { url: STORAGE_URL, messageError: 'entity locked' })
    )

    const res =
      await createNiceConnection(connectionOptions()).getExtractData(
        extractOptions
      )

    expect(res).toMatchObject({
      success: false,
      code: 'JOB_FAILED',
      details: { status: 'FAILED', messageError: 'entity locked' },
    })
    expect(calls.some((call) => call.url === STORAGE_URL)).toBe(false)
  })

  it('refuses null options with INVALID_REQUEST and no fetch', async () => {
    const { calls } = stubExtract(() => text('should not be fetched'))

    const res = await createNiceConnection(connectionOptions()).getExtractData(
      null as never
    )

    expect(res).toMatchObject({ success: false, code: 'INVALID_REQUEST' })
    expect(calls).toHaveLength(0)
  })

  it.each<[string, RouteHandler, string, { timeout?: number }]>([
    [
      'an HTTP error',
      () => text('Server error', { status: 500 }),
      STORAGE_URL,
      {},
    ],
    [
      'a timeout',
      () => new Promise<Response>(() => {}),
      STORAGE_URL,
      { timeout: 50 },
    ],
    [
      'a refused URL',
      () => text('should not be fetched'),
      'http://files.storage.example/extract.csv',
      {},
    ],
  ])(
    'prefixes the message of %s on the download with the action name',
    async (_, download, url, call) => {
      stubExtract(download, statusBody('SUCCEEDED', { url }))

      const res = await createNiceConnection(
        connectionOptions()
      ).getExtractData({ ...extractOptions, ...call })

      expect(res.success).toBe(false)
      expect(res.success ? '' : res.error).toMatch(
        /^Error in getExtractData: \S/
      )
    }
  )
})
