interface ToneOptions {
  frequency: number
  startAt: number
  duration: number
  volume: number
  type?: OscillatorType
}

interface AlarmNodes {
  sources: OscillatorNode[]
  output: GainNode
  timerId: number | null
}

export class AudioEngine {
  private context: AudioContext | null = null
  private alarmNodes: AlarmNodes | null = null
  private impulseBuffer: AudioBuffer | null = null
  private alarmMuted = false

  get isAlarmMuted() {
    return this.alarmMuted
  }

  async unlock() {
    const context = this.getContext()
    if (context.state === 'suspended') {
      await context.resume()
    }
  }

  playWarning() {
    const context = this.getContext()
    const now = context.currentTime

    this.playTone(context, {
      frequency: 392,
      startAt: now,
      duration: 0.11,
      volume: 0.12,
      type: 'sine',
    })
    this.playTone(context, {
      frequency: 330,
      startAt: now + 0.18,
      duration: 0.14,
      volume: 0.14,
      type: 'sine',
    })
  }

  playSuccess() {
    const context = this.getContext()
    const now = context.currentTime

    this.playTone(context, {
      frequency: 880,
      startAt: now,
      duration: 0.09,
      volume: 0.1,
      type: 'sine',
    })
    this.playTone(context, {
      frequency: 1320,
      startAt: now + 0.08,
      duration: 0.16,
      volume: 0.12,
      type: 'sine',
    })
  }

  startAlarm() {
    if (this.alarmNodes) return

    const context = this.getContext()
    const now = context.currentTime
    const output = context.createGain()
    const rpmGain = context.createGain()
    const triAGain = context.createGain()
    const triBGain = context.createGain()
    const overtoneGain = context.createGain()
    const dryGain = context.createGain()
    const wetGain = context.createGain()
    const hornPeak = context.createBiquadFilter()
    const lowpass = context.createBiquadFilter()
    const convolver = context.createConvolver()

    const rotorASine = context.createOscillator()
    const rotorATri = context.createOscillator()
    const rotorBSine = context.createOscillator()
    const rotorBTri = context.createOscillator()
    const overtone = context.createOscillator()

    output.gain.setValueAtTime(this.alarmMuted ? 0 : 0.0001, now)
    if (!this.alarmMuted) {
      output.gain.linearRampToValueAtTime(1, now + 0.5)
    }

    hornPeak.type = 'peaking'
    hornPeak.frequency.setValueAtTime(850, now)
    hornPeak.Q.setValueAtTime(1.0, now)
    hornPeak.gain.setValueAtTime(2.5, now)

    lowpass.type = 'lowpass'
    lowpass.Q.setValueAtTime(0.7, now)

    rotorASine.type = 'sine'
    rotorATri.type = 'triangle'
    rotorBSine.type = 'sine'
    rotorBTri.type = 'triangle'
    overtone.type = 'sine'

    triAGain.gain.setValueAtTime(0.38, now)
    triBGain.gain.setValueAtTime(0.30, now)
    overtoneGain.gain.setValueAtTime(0.12, now)

    convolver.buffer = this.getSirenImpulse(context)
    dryGain.gain.setValueAtTime(0.68, now)
    wetGain.gain.setValueAtTime(0.32, now)

    rotorASine.connect(hornPeak)
    rotorATri.connect(triAGain)
    triAGain.connect(hornPeak)

    rotorBSine.connect(hornPeak)
    rotorBTri.connect(triBGain)
    triBGain.connect(hornPeak)

    overtone.connect(overtoneGain)
    overtoneGain.connect(hornPeak)

    hornPeak.connect(lowpass)
    lowpass.connect(rpmGain)

    rpmGain.connect(dryGain)
    rpmGain.connect(convolver)
    convolver.connect(wetGain)
    dryGain.connect(output)
    wetGain.connect(output)
    output.connect(context.destination)

    const cycleSeconds = 9.0
    const curveDuration = cycleSeconds - 0.005
    const initialCurves = this.buildSmoothSirenCurves(true)
    const loopCurves = this.buildSmoothSirenCurves(false)

    const scheduleCycle = (startAt: number, curves: ReturnType<AudioEngine['buildSmoothSirenCurves']>) => {
      rotorASine.frequency.setValueCurveAtTime(curves.freqA, startAt, curveDuration)
      rotorATri.frequency.setValueCurveAtTime(curves.freqA, startAt, curveDuration)
      rotorBSine.frequency.setValueCurveAtTime(curves.freqB, startAt, curveDuration)
      rotorBTri.frequency.setValueCurveAtTime(curves.freqB, startAt, curveDuration)
      overtone.frequency.setValueCurveAtTime(curves.freqOct, startAt, curveDuration)
      lowpass.frequency.setValueCurveAtTime(curves.cutoff, startAt, curveDuration)
      rpmGain.gain.setValueCurveAtTime(curves.gain, startAt, curveDuration)
    }

    scheduleCycle(now, initialCurves)
    let nextCycleAt = now + cycleSeconds
    const timerId = window.setInterval(() => {
      if (!this.alarmNodes || !this.context) return
      if (this.context.currentTime + 2.5 >= nextCycleAt) {
        scheduleCycle(nextCycleAt, loopCurves)
        nextCycleAt += cycleSeconds
      }
    }, 1000)

    const sources = [rotorASine, rotorATri, rotorBSine, rotorBTri, overtone]
    for (const source of sources) {
      source.start(now)
    }
    this.alarmNodes = { sources, output, timerId }
  }

  setAlarmMuted(muted: boolean) {
    this.alarmMuted = muted
    if (!this.alarmNodes || !this.context) return
    const now = this.context.currentTime
    this.alarmNodes.output.gain.cancelScheduledValues(now)
    this.alarmNodes.output.gain.setTargetAtTime(muted ? 0 : 1, now, 0.015)
  }

  stopAlarm() {
    if (!this.alarmNodes) return

    const { sources, output, timerId } = this.alarmNodes
    if (timerId !== null) window.clearInterval(timerId)
    const now = this.context?.currentTime ?? 0
    output.gain.cancelScheduledValues(now)
    output.gain.setTargetAtTime(0, now, 0.02)

    for (const source of sources) {
      source.stop(now + 0.1)
    }
    this.alarmNodes = null
  }

  async dispose() {
    this.stopAlarm()
    this.impulseBuffer = null
    if (this.context) {
      await this.context.close()
      this.context = null
    }
  }

  private buildSmoothSirenCurves(isInitial: boolean) {
    const steps = 256
    const freqA = new Float32Array(steps)
    const freqB = new Float32Array(steps)
    const freqOct = new Float32Array(steps)
    const cutoff = new Float32Array(steps)
    const gain = new Float32Array(steps)

    const startRatio = isInitial ? 0 : 0.08
    const minFreq = 200
    const maxFreq = 520
    const endFreq = 225

    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1)
      let norm: number
      if (t < 0.38) {
        const u = t / 0.38
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * u)
        norm = startRatio + (1 - startRatio) * eased
      } else if (t < 0.52) {
        norm = 1
      } else {
        const u = (t - 0.52) / 0.48
        const eased = 0.5 - 0.5 * Math.cos(Math.PI * u)
        const endRatio = (endFreq - minFreq) / (maxFreq - minFreq)
        norm = 1 - (1 - endRatio) * eased
      }

      const f = minFreq + (maxFreq - minFreq) * norm
      freqA[i] = f
      freqB[i] = f * 1.2
      freqOct[i] = f * 2
      cutoff[i] = 420 + 1230 * norm
      gain[i] = 0.07 + 0.15 * norm
    }

    return { freqA, freqB, freqOct, cutoff, gain }
  }

  private getSirenImpulse(context: AudioContext) {
    if (this.impulseBuffer && this.impulseBuffer.sampleRate === context.sampleRate) {
      return this.impulseBuffer
    }
    const length = Math.round(context.sampleRate * 2.0)
    const buffer = context.createBuffer(2, length, context.sampleRate)
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel)
      let prev = 0
      for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 2.4)
        const noise = (Math.random() * 2 - 1) * decay
        prev = prev * 0.78 + noise * 0.22
        data[i] = prev
      }
    }
    this.impulseBuffer = buffer
    return buffer
  }

  private getContext() {
    if (!this.context) {
      this.context = new AudioContext()
    }
    if (this.context.state === 'suspended') {
      void this.context.resume()
    }
    return this.context
  }

  private playTone(context: AudioContext, options: ToneOptions) {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const endAt = options.startAt + options.duration

    oscillator.type = options.type ?? 'sine'
    oscillator.frequency.setValueAtTime(options.frequency, options.startAt)
    gain.gain.setValueAtTime(0, options.startAt)
    gain.gain.linearRampToValueAtTime(options.volume, options.startAt + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt)

    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(options.startAt)
    oscillator.stop(endAt + 0.02)
  }
}
