/**
 * aec-processor.js
 *
 * Acoustic Echo Cancellation AudioWorklet using an NLMS (Normalized Least
 * Mean Squares) adaptive filter — pure JS, no WASM. It replaces the plain
 * pcm-capture worklet when full-duplex mode is enabled: instead of muting the
 * mic while translated audio plays, it subtracts the echo of that audio from
 * the mic signal so both parties can talk at once.
 *
 * Inputs (connect in this order from the main thread):
 *   inputs[0]  = NEAR — the raw microphone signal (mono)
 *   inputs[1]  = FAR  — the reference: exactly what is being played out the
 *                       speakers (the translated TTS). MUST share this same
 *                       AudioContext so it is sample-aligned with the mic.
 *
 * Output:
 *   The echo-cancelled near signal is batched into Int-friendly Float32 chunks
 *   and posted to the main thread (same contract as pcm-capture-processor),
 *   where it is converted to Int16 PCM and streamed to STT.
 *
 * Algorithm (per sample n):
 *   yhat = Σ w[k] · far[n-k]                 (estimated echo)
 *   e    = near[n] − yhat                     (echo-removed output)
 *   if not double-talk:
 *     w[k] += μ · e · far[n-k] / (‖far‖² + δ) (NLMS weight update)
 *
 * A simple double-talk detector freezes adaptation when the near signal is much
 * louder than the predicted echo (i.e. the local user is genuinely speaking
 * over the playback) so we don't diverge the filter on their voice.
 *
 * Tuning knobs (processorOptions): filterLength, mu, batchSize.
 * filterLength 1024 ≈ 64 ms echo tail at 16 kHz — covers the dominant early
 * reflections; raise toward 2048 for longer/roomier echo at higher CPU cost.
 */

class AECProcessor extends AudioWorkletProcessor {
  constructor (options) {
    super()
    const opts = options?.processorOptions || {}
    this._L = opts.filterLength || 1024
    this._mu = opts.mu || 0.3
    this._delta = 1e-3
    this._batchSize = opts.batchSize || 512

    // Adaptive filter weights and a circular history of the far signal.
    this._w = new Float32Array(this._L)
    this._farHist = new Float32Array(this._L)
    this._histPos = 0
    // Running sum of far² over the window, maintained incrementally for the
    // NLMS normalization (avoids an O(L) sum every sample).
    this._farEnergy = 0

    // Output batching (same contract as pcm-capture-processor).
    this._buffer = new Float32Array(this._batchSize)
    this._bufferPos = 0
    this._stopped = false

    this.port.onmessage = e => {
      if (e?.data?.type === 'stop') this._stopped = true
    }
  }

  process (inputs) {
    if (this._stopped) return false

    const near = inputs[0]?.[0]
    const far = inputs[1]?.[0]

    // No mic input → nothing to do this quantum.
    if (!near) return true

    const L = this._L
    const w = this._w
    const hist = this._farHist

    for (let i = 0; i < near.length; i++) {
      const farSample = far ? (far[i] || 0) : 0

      // --- Update far history (circular) + running energy ---
      const oldest = hist[this._histPos]
      this._farEnergy += farSample * farSample - oldest * oldest
      if (this._farEnergy < 0) this._farEnergy = 0 // guard fp drift
      hist[this._histPos] = farSample
      this._histPos = (this._histPos + 1) % L

      // --- Estimate echo: convolve weights with far history ---
      // hist is circular; index k taps back from the newest sample.
      let yhat = 0
      let idx = this._histPos - 1
      if (idx < 0) idx += L
      for (let k = 0; k < L; k++) {
        yhat += w[k] * hist[idx]
        idx--
        if (idx < 0) idx += L
      }

      const nearSample = near[i]
      const e = nearSample - yhat

      // --- Double-talk guard: only adapt when there is meaningful far
      // energy and the residual isn't dominated by local speech. If the
      // near signal is much larger than the estimated echo, the user is
      // talking over playback — freeze adaptation to avoid divergence.
      const farActive = this._farEnergy > 1e-4
      const doubleTalk = Math.abs(nearSample) > 3 * Math.abs(yhat) + 0.02
      if (farActive && !doubleTalk) {
        const norm = this._farEnergy + this._delta
        const step = (this._mu * e) / norm
        let jdx = this._histPos - 1
        if (jdx < 0) jdx += L
        for (let k = 0; k < L; k++) {
          w[k] += step * hist[jdx]
          jdx--
          if (jdx < 0) jdx += L
        }
      }

      // Output the echo-cancelled sample (clamped).
      const out = e < -1 ? -1 : e > 1 ? 1 : e
      this._buffer[this._bufferPos++] = out
      if (this._bufferPos >= this._batchSize) {
        const chunk = this._buffer.slice(0)
        this.port.postMessage(chunk, [chunk.buffer])
        this._bufferPos = 0
      }
    }

    return true
  }
}

registerProcessor('aec-processor', AECProcessor)
