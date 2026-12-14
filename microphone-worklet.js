class PCMProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.rate = options?.processorOptions?.sampleRate === 24000 ? 24000 : 16000;
    this.sum = 0;
    this.count = 0;
    this.phase = 0;
    this.buffer = [];
    this.port.onmessage = (e) => {
      if (e.data === "flush") this.flush();
    };
  }
  flush() {
    if (this.buffer.length) {
      const pcm = new Int16Array(this.buffer);
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
      this.buffer = [];
    }
    this.port.postMessage({ flushed: true });
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.phase += this.rate;
      if (this.phase >= sampleRate) {
        this.phase -= sampleRate;
        const s = Math.max(-1, Math.min(1, this.sum / this.count));
        this.buffer.push(Math.round(s * (s < 0 ? 32768 : 32767)));
        this.sum = 0;
        this.count = 0;
      }
    }
    if (this.buffer.length >= this.rate / 10) {
      const pcm = new Int16Array(this.buffer);
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
      this.buffer = [];
    }
    return true;
  }
}
registerProcessor("pcm-capture", PCMProcessor);
