import { describe, it, expect } from 'vitest'

import { ResponseParseError } from '../src/errors.js'
import {
  safeParseTokenResponse,
  safeParseStartExtract,
  safeParseExtractStatus,
} from '../src/utils/parsers.js'

describe('safeParseTokenResponse', () => {
  const fixture = {
    access_token: 'sometoken',
    token_type: 'Bearer',
    expires_in: 3600,
  }

  it('accepts a well-formed body', () => {
    const expected = { accessToken: fixture.access_token, expiresIn: 3600 }
    expect(safeParseTokenResponse(fixture)).toStrictEqual(expected)
  })

  it('rejects a body without access_token', () => {
    expect(() => safeParseTokenResponse({ result: 'bad result' })).toThrowError(
      'Incorrect response format; unable to parse token'
    )
  })

  it('rejects null', () => {
    expect(() => safeParseTokenResponse(null)).toThrowError(ResponseParseError)
  })

  it('rejects a string', () => {
    expect(() => safeParseTokenResponse('not json')).toThrowError(
      ResponseParseError
    )
  })
})

describe('safeParseStartExtract', () => {
  const fixture = 'someJobId'

  it('accepts a non-empty job ID string', () => {
    expect(safeParseStartExtract(fixture)).toStrictEqual(fixture)
  })

  it('rejects undefined', () => {
    expect(() => safeParseStartExtract(undefined)).toThrowError(
      'Incorrect response format; unable to parse Job ID'
    )
  })

  it('rejects null', () => {
    expect(() => safeParseStartExtract(null)).toThrowError(ResponseParseError)
  })

  it('rejects an empty string', () => {
    expect(() => safeParseStartExtract('')).toThrowError(ResponseParseError)
  })
})

describe('safeParseExtractStatus', () => {
  const fixture = {
    jobStatus: {
      id: 'JobId',
      status: 'SUCCEEDED',
      result: {
        url: 'https://s3.example.amazonaws.com/results-bucket/data-extraction/someId',
        messageError: 'some error message',
      },
    },
  }

  it('accepts a well-formed body', () => {
    expect(safeParseExtractStatus(fixture)).toStrictEqual(fixture)
  })

  it('rejects a body without jobStatus', () => {
    expect(() => safeParseExtractStatus({ result: 'bad result' })).toThrowError(
      'Incorrect response format; unable to parse extract status response'
    )
  })

  it('rejects a messageError that is neither a string nor null', () => {
    const res = {
      jobStatus: {
        ...fixture.jobStatus,
        result: { ...fixture.jobStatus.result, messageError: 42 },
      },
    }
    expect(() => safeParseExtractStatus(res)).toThrowError(ResponseParseError)
  })

  it('rejects null', () => {
    expect(() => safeParseExtractStatus(null)).toThrowError(ResponseParseError)
  })

  it('rejects a string', () => {
    expect(() => safeParseExtractStatus('not json')).toThrowError(
      ResponseParseError
    )
  })
})
