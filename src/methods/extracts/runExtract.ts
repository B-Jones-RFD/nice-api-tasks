import type {
  ActionFactory,
  RunExtractAction,
  RunExtractOptions,
} from '../../types.js'
import { createConnectionContext } from '../../context.js'
import { JobError, toFailure } from '../../errors.js'
import { failure, success } from '../../result.js'
import { poll, resolvePoll } from '../../utils/poll.js'
import { checkCallOptions, checkPollOptions } from '../callOptions.js'
import { startExtract } from './startExtract.js'
import { getExtractStatus } from './getExtractStatus.js'

/**
 * Creates the `runExtract` workflow: starts a data extract job and polls its
 * status until it ends. Never throws or rejects; a job that ends in a status
 * other than `SUCCEEDED` is a `JOB_FAILED` failure. See
 * {@link NiceConnection.runExtract} for parameters and results.
 * @see https://developer.niceincontact.com/API/DataExtractionAPI
 */
export const runExtract: ActionFactory<RunExtractAction> = (
  connectionOptions,
  context
) => {
  const ctx = context ?? createConnectionContext(connectionOptions)
  const start = startExtract(connectionOptions, ctx)
  const getStatus = getExtractStatus(connectionOptions, ctx)
  return async (options) => {
    try {
      const call = checkCallOptions(options)
      checkPollOptions(call.poll)
      const { poll: pollOptions, ...startOptions } = call as RunExtractOptions
      const { timeout, signal } = startOptions
      const { intervalMs, maxAttempts } = resolvePoll(pollOptions)

      const started = await start(startOptions)
      if (!started.success) return started
      const jobId = started.data

      const result = await poll({
        fn: () => getStatus({ jobId, timeout, signal }),
        done: (res) => !res.success || res.data.jobStatus.status !== 'RUNNING',
        intervalMs,
        maxAttempts,
        signal,
      })
      if (!result.success) return result
      if (signal?.aborted)
        return failure('Error in runExtract: the call was aborted', 'ABORTED')

      const { status, result: output } = result.data.jobStatus
      if (status === 'RUNNING')
        throw new JobError(
          'POLL_EXHAUSTED',
          `job ${jobId} did not finish within ${maxAttempts} checks`
        )
      if (status !== 'SUCCEEDED')
        throw new JobError(
          'JOB_FAILED',
          `job ${jobId} ended with status '${status}'${
            output.messageError ? `: ${output.messageError}` : ''
          }`,
          { status, messageError: output.messageError }
        )
      return success(result.data)
    } catch (error) {
      return toFailure('runExtract', error)
    }
  }
}
