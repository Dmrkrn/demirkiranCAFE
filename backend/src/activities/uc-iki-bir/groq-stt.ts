const HALLUCINATION_PATTERNS = [
    /^altyaz[iı]/i,
    /abone ol/i,
    /^te[sş]ekk[uü]rler\.?$/i,
    /^izledi[gğ]iniz i[cç]in/i,
    /^\.+$/,
    /^m[uü]zik$/i,
    /^\[.*\]$/,
];

export async function transcribeWithGroq(
    wavBuffer: Buffer,
    apiKey: string,
    promptHint: string,
): Promise<{ ok: boolean; text: string; error?: string }> {
    if (!apiKey) {
        return { ok: false, text: '', error: 'GROQ_API_KEY tanımlı değil.' };
    }
    if (!wavBuffer || wavBuffer.length < 100) {
        return { ok: true, text: '' };
    }

    try {
        const form = new FormData();
        const blob = new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' });
        form.append('file', blob, 'utterance.wav');
        form.append('model', 'whisper-large-v3-turbo');
        form.append('language', 'tr');
        form.append('response_format', 'json');
        form.append('temperature', '0');
        if (promptHint) {
            form.append('prompt', promptHint.slice(0, 800));
        }

        const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
            },
            body: form,
            signal: AbortSignal.timeout(6000),
        });

        if (!res.ok) {
            const errBody = await res.text().catch(() => '');
            return { ok: false, text: '', error: `Groq HTTP ${res.status}: ${errBody.slice(0, 120)}` };
        }

        const data = (await res.json()) as { text?: string };
        const text = (data.text || '').trim();
        if (!text || text.length < 2) return { ok: true, text: '' };
        if (HALLUCINATION_PATTERNS.some((re) => re.test(text))) {
            return { ok: true, text: '' };
        }
        return { ok: true, text };
    } catch (err: any) {
        return { ok: false, text: '', error: err?.message || 'Groq bağlantı hatası' };
    }
}
