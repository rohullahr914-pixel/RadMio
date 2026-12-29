/* AudioWorklet, loaded only after explicit microphone opt-in. Convert mono float
 * frames to little-endian PCM at 16 kHz, preserving phase across render blocks. */
class VoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.phase = this.count = this.sum = this.index = 0;
    this.packet = new DataView(new ArrayBuffer(2560));
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (const sample of input) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const value = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = this.count = 0;
      this.packet.setInt16(this.index, value * 32767, true);
      this.index += 2;
      if (this.index === this.packet.byteLength) {
        this.port.postMessage(this.packet.buffer, [this.packet.buffer]);
        this.packet = new DataView(new ArrayBuffer(2560));
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor('radmio-capture', VoiceCapture);
