import { afterEach, describe, expect, it, vi } from 'vitest'

import { createNiceConnection, type StartExtractOptions } from '../src/index.js'
import {
  BASE_URL,
  connectionOptions,
  json,
  stubFetch,
  text,
  tokenBody,
} from './test-utils.js'

const JOBS_ROUTE = 'POST /data-extraction/v1/jobs'
const JOBS_URL = `${BASE_URL}/data-extraction/v1/jobs`

const extract: StartExtractOptions = {
  entityName: 'contacts',
  version: '4',
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2026-01-02T00:00:00.000Z',
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('startExtract', () => {
  it('posts the extract request and returns the job ID from a text body', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody('token-1')),
      [JOBS_ROUTE]: () => text('job-42'),
    })

    const res =
      await createNiceConnection(connectionOptions()).startExtract(extract)

    expect(res).toStrictEqual({ success: true, data: 'job-42' })
    expect(calls).toHaveLength(2)
    const call = calls[1]
    expect(call.method).toBe('POST')
    expect(call.url).toBe(JOBS_URL)
    expect(call.headers.get('content-type')).toBe('application/json')
    expect(call.headers.get('authorization')).toBe('Bearer token-1')
    expect(JSON.parse(call.body ?? '')).toStrictEqual({
      entityName: extract.entityName,
      version: extract.version,
      startDate: extract.startDate,
      endDate: extract.endDate,
    })
  })

  it('sends only the four extract fields in the body', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [JOBS_ROUTE]: () => text('job-42'),
    })

    await createNiceConnection(connectionOptions()).startExtract({
      ...extract,
      timeout: 5000,
    })

    expect(Object.keys(JSON.parse(calls[1].body ?? '{}'))).toStrictEqual([
      'entityName',
      'version',
      'startDate',
      'endDate',
    ])
  })

  const fields = ['entityName', 'version', 'startDate', 'endDate'] as const
  const invalid: Array<[string, unknown, string]> = [
    ...fields.flatMap((field): Array<[string, unknown, string]> => {
      const missing: Record<string, unknown> = { ...extract }
      delete missing[field]
      return [
        [`${field} missing`, missing, field],
        [`${field} empty`, { ...extract, [field]: '' }, field],
      ]
    }),
    ['null options', null, 'entityName'],
    ['timeout 0', { ...extract, timeout: 0 }, 'timeout'],
  ]

  it.each(invalid)(
    'refuses %s with INVALID_REQUEST before any fetch',
    async (_label, options, option) => {
      const { calls } = stubFetch({})

      const res = await createNiceConnection(connectionOptions()).startExtract(
        options as StartExtractOptions
      )

      expect(res.success).toBe(false)
      if (res.success) return
      expect(res.code).toBe('INVALID_REQUEST')
      expect(res.error).toContain(`'${option}'`)
      expect(calls).toHaveLength(0)
    }
  )

  it('does not retry a 503, even with retry configured', async () => {
    const { calls } = stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [JOBS_ROUTE]: () => text('Service Unavailable', { status: 503 }),
    })

    const res = await createNiceConnection(
      connectionOptions({ retry: { retries: 3, baseDelayMs: 0 } })
    ).startExtract(extract)

    expect(res).toMatchObject({ success: false, code: 'HTTP', status: 503 })
    expect(calls.filter((call) => call.url === JOBS_URL)).toHaveLength(1)
  })

  it.each([
    ['an empty body', () => text('')],
    ['a null body', () => json(null)],
  ])('gives PARSE for %s', async (_label, respond) => {
    stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [JOBS_ROUTE]: respond,
    })

    const res =
      await createNiceConnection(connectionOptions()).startExtract(extract)

    expect(res).toMatchObject({ success: false, code: 'PARSE' })
  })

  it.each([
    ['an HTTP failure', () => text('Bad Request', { status: 400 })],
    ['a parse failure', () => text('')],
  ])('prefixes the error message for %s', async (_label, respond) => {
    stubFetch({
      'POST /auth/token': () => json(tokenBody()),
      [JOBS_ROUTE]: respond,
    })

    const res =
      await createNiceConnection(connectionOptions()).startExtract(extract)

    expect(res.success).toBe(false)
    if (res.success) return
    expect(res.error.startsWith('Error in startExtract: ')).toBe(true)
  })

  it('prefixes the error message for a refused call', async () => {
    stubFetch({})

    const res = await createNiceConnection(connectionOptions()).startExtract({
      ...extract,
      version: '',
    })

    expect(res.success).toBe(false)
    if (res.success) return
    expect(res.error).toBe(
      "Error in startExtract: 'version' must be a non-empty string"
    )
  })
})
