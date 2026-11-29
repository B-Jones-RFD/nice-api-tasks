import type {
  ActionFactory,
  GetExtractStatusAction,
  RequestOptions,
} from '../../types.js'
import { resolveOptions } from '../../options.js'
import { createConnectionContext } from '../../context.js'
import { checkCallOptions, requireString } from '../callOptions.js'
import { toFailure } from '../../errors.js'
import { success } from '../../result.js'
import { withRetry } from '../../retry.js'
import { safeParseExtractStatus } from '../../utils/parsers.js'
import { execute } from '../../nice/index.js'

/**
 * Creates the `getExtractStatus` action: reads the status of a data extract job.
 * See {@link NiceConnection.getExtractStatus} for parameters and results.
 * @see https://developer.niceincontact.com/API/DataExtractionAPI#/ExtractingData/getJobStatus
 */
export const getExtractStatus: ActionFactory<GetExtractStatusAction> = (
  connectionOptions,
  context
) => {
  const resolved = resolveOptions(connectionOptions)
  const ctx = context ?? createConnectionContext(connectionOptions)
  return async (options) => {
    try {
      const call = checkCallOptions(options)
      const jobId = requireString(call, 'jobId')
      // Encoded so a jobId holding `/`, `?` or `#` cannot change the path or query.
      const route = `/data-extraction/v1/jobs/${encodeURIComponent(jobId)}`
      const request = call as RequestOptions
      return await withRetry(resolved.retry, request.signal, async () => {
        try {
          const response = await execute({
            options: resolved,
            context: ctx,
            request,
            route,
          })
          return success(safeParseExtractStatus(response))
        } catch (error) {
          return toFailure('getExtractStatus', error)
        }
      })
    } catch (error) {
      return toFailure('getExtractStatus', error)
    }
  }
}
