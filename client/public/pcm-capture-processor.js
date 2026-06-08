/**
 * pcm-capture-processor.js
 *
 * AudioWorklet that captures mono Float32 audio frames from the input stream
 * and posts them to the main thread via the port. Runs on the dedicated
 * AudioWorklet thread — no main-thread blocking, no glitching.
 *
 * This is the modern replacement for ScriptProcessorNode (deprecated in
 * the Web Audio API for years).
 *
 * Frames are 128 samples by default (the smallest unit the audio graph
 * processes). We batch multiple frames into ~512-sample chunks (≈32 ms at
 * 16 kHz) before posting to avoid postMessage spam.
 *
 * Loaded via:
 *   await audioContext.audioWorklet.addModule('/pcm-capture-processor.js')
 *   const node = new AudioWorkletNode(audioContext, 'pcm-capture-processor')
 *   node.port.onmessage = (e) => { ... e.data is Float32Array ... }
 */

class PCMCaptureProcessor extends AudioWorkletProcessor {
  constructor (options) {
    super()
    // Frames are 128 samples; batch up to ~512 samples per postMessage
    // (4 frames). This is ~32 ms at 16 kHz — low latency, low postMessage rate.
    this._batchSize = options?.processorOptions?.batchSize || 512
    this._buffer = new Float32Array(this._batchSize)
    this._bufferPos = 0
    this._stopped = false

    // The main thread can post { type: 'stop' } to gracefully end us.
    this.port.onmessage = e => {
      if (e?.data?.type === 'stop') this._stopped = true
    }
  }

  process (inputs) {
    if (this._stopped) return false // returning false terminates the node

    const input = inputs[0]
    if (!input || input.length === 0) return true

    // Mono only — take channel 0
    const channel = input[0]
    if (!channel) return true

    for (let i = 0; i < channel.length; i++) {
      this._buffer[this._bufferPos++] = channel[i]
      if (this._bufferPos >= this._batchSize) {
        // Copy & post; reset position
        const out = this._buffer.slice(0)
        this.port.postMessage(out, [out.buffer])
        this._bufferPos = 0
      }
    }

    return true
  }
}

registerProcessor('pcm-capture-processor', PCMCaptureProcessor)
