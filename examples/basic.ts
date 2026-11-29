/**
 * Usage examples. Not part of the published package. `pnpm lint` type-checks
 * them so they stay in step with the API, and each runs with
 * `node examples/<name>.ts` after `pnpm run build`. Import the package by name
 * (`@b-jones-rfd/nice-api-tasks`), as a caller would.
 */
import {
  createNiceConnection,
  isTransientFailure,
} from '@b-jones-rfd/nice-api-tasks'
import { env } from './env.ts'

const nice = createNiceConnection({
  baseUrl: env('NICE_BASE_URL'), // e.g. https://api-na1.niceincontact.com
  clientId: env('NICE_CLIENT_ID'),
  clientSecret: env('NICE_CLIENT_SECRET'),
  username: env('NICE_USERNAME'),
  password: env('NICE_PASSWORD'),
  retry: { retries: 3 }, // retries getExtractStatus on 429/502/503/504
})

const range = {
  entityName: 'contacts',
  version: '4',
  startDate: '2026-11-01',
  endDate: '2026-11-02',
}

// Write: start a job (never retried).
const job = await nice.startExtract(range)
if (!job.success) {
  console.error(job.code, job.error)
} else {
  // Read: check it once, with a 10 s budget.
  const status = await nice.getExtractStatus({
    jobId: job.data,
    signal: AbortSignal.timeout(10_000),
  })
  if (status.success) console.log('status:', status.data.jobStatus.status)
  else
    console.error(
      status.code,
      isTransientFailure(status) ? '(transient)' : '',
      status.error
    )
}

// Workflow: start, poll every 2 s for up to a minute, then download.
const file = await nice.getExtractData({
  ...range,
  poll: { intervalMs: 2000, maxAttempts: 30 },
})
if (file.success) console.log(file.data.slice(0, 500))
else console.error(file.code, file.error)
