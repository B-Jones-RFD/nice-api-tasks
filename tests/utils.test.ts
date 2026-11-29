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

  it('should pass with correct data', () => {
    const res = fixture
    const expected = { accessToken: fixture.access_token, expiresIn: 3600 }
    const parsed = safeParseTokenResponse(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when token is incorrect type', () => {
    const res = {
      result: 'bad result',
    }
    expect(() => safeParseTokenResponse(res)).toThrowError(
      'Incorrect response format; unable to parse token'
    )
  })

  it('should throw ResponseParseError for null', () => {
    expect(() => safeParseTokenResponse(null)).toThrowError(ResponseParseError)
  })

  it('should throw ResponseParseError for a string', () => {
    expect(() => safeParseTokenResponse('not json')).toThrowError(
      ResponseParseError
    )
  })
})

describe('safeParseStartExtract', () => {
  const fixture = 'someJobId'

  it('should pass with correct data', () => {
    const res = fixture
    const expected = fixture
    const parsed = safeParseStartExtract(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when token is incorrect type', () => {
    const res = undefined
    expect(() => safeParseStartExtract(res)).toThrowError(
      'Incorrect response format; unable to parse Job ID'
    )
  })

  it('should throw ResponseParseError for null', () => {
    expect(() => safeParseStartExtract(null)).toThrowError(ResponseParseError)
  })

  it('should throw ResponseParseError for an empty string', () => {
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

  it('should pass with correct data', () => {
    const res = fixture
    const expected = fixture
    const parsed = safeParseExtractStatus(res)
    expect(parsed).toStrictEqual(expected)
  })

  it('should fail when token is incorrect type', () => {
    const res = {
      result: 'bad result',
    }
    expect(() => safeParseExtractStatus(res)).toThrowError(
      'Incorrect response format; unable to parse extract status response'
    )
  })

  it('should throw ResponseParseError for null', () => {
    expect(() => safeParseExtractStatus(null)).toThrowError(ResponseParseError)
  })

  it('should throw ResponseParseError for a string', () => {
    expect(() => safeParseExtractStatus('not json')).toThrowError(
      ResponseParseError
    )
  })
})
