import { mergePdf, type MergeJob } from './mergePdf'
self.onmessage = async ({ data }: MessageEvent<MergeJob>) => {
  try {
    const blob = await mergePdf(data, (progress) => self.postMessage({ progress }))
    self.postMessage({ blob })
  } catch (err) {
    self.postMessage({
      error: err instanceof Error ? err.message : 'PDF konnte nicht erweitert werden.',
    })
  }
}
