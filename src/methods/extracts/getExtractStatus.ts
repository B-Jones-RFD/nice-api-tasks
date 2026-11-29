import type { Action, ExtractStatusResponse } from '../../types.js'
import { safeDataExtractStatusResponse } from '../../utils/parsers.js'
import { execute } from '../../nice/index.js'

/**
 * Get Extract Status
 *
 * Gets status of extract job.
 * @see https://developer.niceincontact.com/API/DataExtractionAPI#/ExtractingData/extractData
 */
export const getExtractStatus: Action<
  {
    jobId: string
    accessToken: string
  },
  ExtractStatusResponse
> = async ({ jobId, accessToken }) => {
  const route = `/data-extraction/v1/jobs/${jobId}`

  const headers = new Headers({
    Authorization: `Bearer ${accessToken}`,
  })

  const response = await execute({
    route,
    headers,
  })

  const result = safeDataExtractStatusResponse(response)
  return result
}
