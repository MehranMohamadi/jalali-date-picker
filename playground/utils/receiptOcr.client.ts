import { createWorker, OEM, type Worker } from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'

export async function recognizeReceipt(image: Blob, onProgress: (progress: number) => void) {
  let worker: Worker | undefined
  let closed = false
  let timeout: ReturnType<typeof setTimeout> | undefined
  let fail: (reason: unknown) => void = () => {}
  const failure = new Promise<never>((_, reject) => {
    fail = reject
    timeout = setTimeout(() => reject(new Error('Receipt OCR timed out')), 60_000)
  })
  const recognition = async () => {
    const started = await createWorker('fas', OEM.LSTM_ONLY, {
      workerPath, corePath, langPath: new URL('/ocr/', location.origin).href,
      workerBlobURL: false, cacheMethod: 'none',
      logger: (event) => { if (!closed && event.status === 'recognizing text') onProgress(event.progress) },
      errorHandler: fail,
    })
    if (closed) {
      await started.terminate()
      return ''
    }
    worker = started
    return (await worker.recognize(image)).data.text.trim()
  }
  try {
    return await Promise.race([recognition(), failure])
  } finally {
    closed = true
    clearTimeout(timeout)
    await worker?.terminate()
  }
}
