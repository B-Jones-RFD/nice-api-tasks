import { createConnectionContext } from './context.js'
import * as methods from './methods/index.js'
import type { NiceConnection, NiceConnectionOptions } from './types.js'

/**
 * Binds every action to one CXone API host and one set of credentials. Validates the options
 * at once and performs no network I/O; the access token is fetched on first use and shared.
 * @param options Where to connect and how to authenticate.
 * @returns A {@link NiceConnection}.
 * @throws {TypeError} When `options` are malformed.
 * @example
 * import { createNiceConnection } from '@b-jones-rfd/nice-api-tasks'
 *
 * const nice = createNiceConnection({
 *   baseUrl: 'https://api-na1.niceincontact.com',
 *   clientId: process.env.NICE_CLIENT_ID!,
 *   clientSecret: process.env.NICE_CLIENT_SECRET!,
 *   username: process.env.NICE_USERNAME!,
 *   password: process.env.NICE_PASSWORD!,
 * })
 * const res = await nice.getExtractData({ entityName: 'contacts', version: '4', startDate: '2026-11-01', endDate: '2026-11-02' })
 * if (res.success) console.log(res.data)
 * else console.error(res.code, res.error)
 */
export function createNiceConnection(
  options: NiceConnectionOptions
): NiceConnection {
  // Validates `options` and throws TypeError when they are malformed.
  const context = createConnectionContext(options)
  return {
    getToken: methods.getToken(options, context),
    startExtract: methods.startExtract(options, context),
    getExtractStatus: methods.getExtractStatus(options, context),
    runExtract: methods.runExtract(options, context),
    getExtractData: methods.getExtractData(options, context),
  }
}
