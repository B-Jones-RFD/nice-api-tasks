import type {
  ActionFactory,
  RequestOptions,
  StartExtractAction,
} from '../../types.js'
import { resolveOptions } from '../../options.js'
import { createConnectionContext } from '../../context.js'
import { toFailure } from '../../errors.js'
import { success } from '../../result.js'
import { execute } from '../../nice/index.js'
import { safeParseStartExtract } from '../../utils/parsers.js'
import { checkCallOptions, requireString } from '../callOptions.js'

/**
 * Creates the `startExtract` action: starts a data extract job and returns its job ID.
 * It is a write, so it is never retried. See {@link NiceConnection.startExtract}
 * for parameters and results.
 * @see https://developer.niceincontact.com/API/DataExtractionAPI#/ExtractingData/extractData
 */
export const startExtract: ActionFactory<StartExtractAction> = (
  connectionOptions,
  context
) => {
  const resolved = resolveOptions(connectionOptions)
  const ctx = context ?? createConnectionContext(connectionOptions)
  return async (options) => {
    try {
      const call = checkCallOptions(options)
      const body = JSON.stringify({
        entityName: requireString(call, 'entityName'),
        version: requireString(call, 'version'),
        startDate: requireString(call, 'startDate'),
        endDate: requireString(call, 'endDate'),
      })
      const { timeout, signal } = call as RequestOptions
      const response = await execute({
        options: resolved,
        context: ctx,
        request: { timeout, signal },
        route: '/data-extraction/v1/jobs',
        body,
      })
      return success(safeParseStartExtract(response))
    } catch (error) {
      return toFailure('startExtract', error)
    }
  }
}
