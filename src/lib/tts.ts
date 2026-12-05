export type GeminiVoiceName = 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';

export const GEMINI_VOICES: Array<{ id: GeminiVoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore (Warm Studio Host)' },
  { id: 'Puck', label: 'Puck (Bright & Cheerful)' },
  { id: 'Charon', label: 'Charon (Deep & Poised)' },
  { id: 'Fenrir', label: 'Fenrir (Bold Executive)' },
  { id: 'Zephyr', label: 'Zephyr (Soft & Gentle)' },
];

let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
}

export async function synthesizeAndPlaySpeech({
  text,
  voiceName = 'Kore',
  style,
}: {
  text: string;
  voiceName?: GeminiVoiceName;
  style?: string;
}): Promise<{ audio: HTMLAudioElement; modelUsed: string }> {
  stopSpeaking();

  const res = await fetch('/api/gemini/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voiceName, style }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Could not synthesize audio.');
  }

  const audioUrl = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
  const audio = new Audio(audioUrl);
  currentAudio = audio;
  await audio.play();

  return { audio, modelUsed: data.modelUsed || 'gemini-3.8-flash-tts' };
}
