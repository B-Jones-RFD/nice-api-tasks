import type { ActionFactory, GetTokenAction, RequestOptions } from '../types.js'
import { createConnectionContext } from '../context.js'
import { toFailure } from '../errors.js'
import { validateNiceOptions } from '../options.js'
import { checkCallOptions } from './callOptions.js'

/**
 * Creates the `getToken` action: returns the access token the connection uses, fetching or
 * refreshing it as needed. See {@link NiceConnection.getToken} for parameters and results.
 * @see https://developer.niceincontact.com/API/AuthenticationAPI#/Token/getToken
 */
export const getToken: ActionFactory<GetTokenAction> = (
  connectionOptions,
  context
) => {
  // Throws TypeError on malformed connection options, by design, even when a context is passed.
  validateNiceOptions(connectionOptions)
  const ctx = context ?? createConnectionContext(connectionOptions)
  return async (options) => {
    try {
      const request = checkCallOptions(options) as RequestOptions
      // The token request is a POST, so it is never retried.
      const token = await ctx.tokens.get(request)
      if (token.success) return token
      // Normalise to exactly one `Error in getToken:` prefix.
      return {
        ...token,
        error: token.error.replace(/^Error in [^:]+:/, 'Error in getToken:'),
      }
    } catch (error) {
      return toFailure('getToken', error)
    }
  }
}
