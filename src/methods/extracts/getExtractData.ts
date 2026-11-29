import type {
  ActionFactory,
  GetExtractDataAction,
  RequestOptions,
  RunExtractOptions,
} from '../../types.js'
import { resolveOptions } from '../../options.js'
import { createConnectionContext } from '../../context.js'
import { toFailure } from '../../errors.js'
import { success } from '../../result.js'
import { download } from '../../nice/download.js'
import { checkCallOptions } from '../callOptions.js'
import { runExtract } from './runExtract.js'

/**
 * Creates the `getExtractData` workflow: runs a data extract job until it ends,
 * then downloads the extract file as text. Never throws or rejects; the
 * failures of `runExtract` are returned as they are. See
 * {@link NiceConnection.getExtractData} for parameters and results.
 * @see https://developer.niceincontact.com/API/DataExtractionAPI
 */
export const getExtractData: ActionFactory<GetExtractDataAction> = (
  connectionOptions,
  context
) => {
  const resolved = resolveOptions(connectionOptions)
  const ctx = context ?? createConnectionContext(connectionOptions)
  const run = runExtract(connectionOptions, ctx)
  return async (options) => {
    try {
      const call = checkCallOptions(options) as RequestOptions
      const status = await run(options as RunExtractOptions)
      if (!status.success) return status
      const { timeout, signal } = call
      return success(
        await download(
          status.data.jobStatus.result.url,
          { timeout, signal },
          timeout ?? resolved.timeout
        )
      )
    } catch (error) {
      return toFailure('getExtractData', error)
    }
  }
}
