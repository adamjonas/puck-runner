import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describeRecording, summarizeRecording } from './tracking-replay'

// npm run replay:tracking -- recordings/session-A.ndjson recordings/session-B.ndjson
const files = process.argv.slice(2).filter(argument => !argument.endsWith('tracking-replay-cli.ts'))
if (files.length === 0) {
  console.error('Give one or more recordings made with RECORD_TRACKING=1 npm run dev:\n' +
    '  npm run replay:tracking -- recordings/session-….ndjson [another.ndjson]')
  process.exitCode = 1
}
for (const file of files) {
  try {
    const lines = readFileSync(file, 'utf8').split('\n')
    console.log(describeRecording(path.basename(file), summarizeRecording(lines)))
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
