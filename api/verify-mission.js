const DEFAULT_MODEL = 'gemini-3.5-flash';
const DEFAULT_FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function buildSoloPrompt(mission, partnerName) {
    const modeContext = mission.mode === 'partner'
        ? `This is a PARTNER mission with friend "${partnerName}".`
        : 'This is a SOLO mission.';

    return `You are a strict sustainability verification AI for GreenJourney.
Selected mission: "${mission.title}" (Category: "${mission.category || ''}"). ${modeContext}
Examine the uploaded image carefully:
1. Does the photo genuinely depict the user doing or showing clear, relevant real-world evidence of THIS specific mission ("${mission.title}")?
2. Reject photos of screens (phones, monitors, TVs with moire patterns, pixel grids, glare, or device/browser borders), downloaded stock photos/Google images, watermarks, memes, blank/blurry images, or photos that match a different mission instead.
3. Rate confidence from 0.0 to 1.0, and set "suspicious": true only if it looks like a downloaded/stock image, screenshot, or photo of a screen.
Reply ONLY in strict JSON without markdown fences: {"isValid": true, "confidence": 0.9, "suspicious": false, "reason": "concise explanation of what is seen and whether it matches the mission"}`;
}

function buildPartnerPrompt(mission, partnerName, proofMode, imageCount) {
    const modeInstructions = proofMode === '2_photos'
        ? `Proof mode: TWO SEPARATE SELFIES (Image 1 = current user's selfie, Image 2 = partner "${partnerName}"'s selfie).
Check BOTH images:
1. Does Image 1 show a real selfie containing a person's face AND clear real-world evidence of "${mission.title}" (${mission.category || ''})?
2. Does Image 2 show a real selfie containing a person's face AND clear real-world evidence of "${mission.title}" (${mission.category || ''})?
3. Reject if either image is missing a person/selfie, lacks clear evidence of "${mission.title}", or looks like a photo of a screen, downloaded stock/Google image, meme, or blurry/unrelated shot.`
        : `Proof mode: ONE SHARED SELFIE with partner "${partnerName}".
Check Image 1:
1. Does the photo clearly show TWO distinct people's faces together in a selfie?
2. Are both people clearly participating/posing with real-world evidence of "${mission.title}" (${mission.category || ''}) visible in the photo (for example, holding collected litter/trash bags, reusable bags, or plant-based meal)?
3. Reject if fewer than two faces are visible, if there is no clear evidence of "${mission.title}", or if it looks like a photo of a screen, downloaded stock/Google image, meme, or blurry/unrelated shot.`;

    return `You are a strict sustainability verification AI for GreenJourney.
Selected PARTNER mission: "${mission.title}" (Category: "${mission.category || ''}").
Uploaded images count: ${imageCount}.
${modeInstructions}
Rate confidence from 0.0 to 1.0, and set "suspicious": true if any image looks like a downloaded/stock image, screenshot, or photo of a screen.
Reply ONLY in strict JSON without markdown fences: {"isValid": true, "confidence": 0.9, "suspicious": false, "reason": "concise explanation of faces and mission evidence seen"}`;
}

function parseGeminiJson(data, fallbackValidReason, fallbackInvalidReason) {
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = rawText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleaned);

    const isValid = Boolean(parsed.isValid);
    const rawConf = typeof parsed.confidence === 'number'
        ? parsed.confidence
        : Number(parsed.confidence);
    const confidence = Number.isFinite(rawConf)
        ? Math.min(1, Math.max(0, rawConf))
        : (isValid ? 0.85 : 0.2);

    return {
        isValid,
        confidence,
        suspicious: Boolean(parsed.suspicious),
        reason: parsed.reason || (isValid ? fallbackValidReason : fallbackInvalidReason)
    };
}

async function callGeminiWithRetry(models, apiKey, payload) {
    let lastStatus = 503;
    let lastText = '';
    let lastModel = models[models.length - 1] || DEFAULT_MODEL;

    for (const model of models) {
        lastModel = model;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

        for (let attempt = 0; attempt < 3; attempt++) {
            const res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify(payload)
            });

            if (res.ok) {
                return { ok: true, data: await res.json(), model };
            }

            lastStatus = res.status;
            lastText = await res.text().catch(() => '');

            // Non-retryable client errors (e.g., 400/401/403) shouldn't waste time retrying
            if (!RETRYABLE_STATUSES.has(res.status) && res.status !== 404) {
                return { ok: false, status: res.status, text: lastText, model };
            }

            // On 404 (model unavailable), move straight to the next fallback model
            if (res.status === 404) {
                break;
            }

            if (attempt < 2) {
                await sleep(500 * (2 ** attempt) + Math.floor(Math.random() * 250));
            }
        }
    }

    return { ok: false, status: lastStatus, text: lastText, model: lastModel };
}

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
        return res.status(500).json({
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'Server missing GEMINI_API_KEY environment variable.'
        });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const mission = body.mission || {};
        const partnerName = String(body.partnerName || '');
        const proofMode = body.proofMode === '2_photos' ? '2_photos' : '1_photo';
        const mode = body.mode === 'partner' ? 'partner' : 'solo';
        const images = Array.isArray(body.images) ? body.images : [];

        if (!images.length || !mission.title) {
            return res.status(400).json({
                isValid: false,
                confidence: 0,
                suspicious: false,
                reason: 'Missing mission details or image payload.'
            });
        }

        const parts = [];
        const promptText = mode === 'partner'
            ? buildPartnerPrompt(mission, partnerName, proofMode, images.length)
            : buildSoloPrompt(mission, partnerName);

        parts.push({ text: promptText });

        images.forEach((img, idx) => {
            if (!img?.base64) return;
            if (mode === 'partner') {
                parts.push({ text: `Image ${idx + 1}:` });
            }
            parts.push({
                inline_data: {
                    mime_type: img.mimeType || 'image/jpeg',
                    data: img.base64
                }
            });
        });

        const primaryModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
        const envFallbacks = (process.env.GEMINI_FALLBACK_MODEL || '')
            .split(',')
            .map((m) => m.trim())
            .filter(Boolean);
        const models = [...new Set([primaryModel, ...envFallbacks, ...DEFAULT_FALLBACK_MODELS])];

        const geminiResult = await callGeminiWithRetry(models, apiKey, {
            contents: [{ parts }]
        });

        if (!geminiResult.ok) {
            return res.status(geminiResult.status).json({
                isValid: false,
                confidence: 0,
                suspicious: false,
                reason: `AI verification failed (${geminiResult.status}) on ${geminiResult.model}: ${geminiResult.text.slice(0, 180) || 'Upstream error'}`
            });
        }

        const result = parseGeminiJson(
            geminiResult.data,
            mode === 'partner' ? 'Partner selfie proof matches the mission.' : 'Photo matches the mission.',
            mode === 'partner' ? 'Partner selfie proof does not meet mission requirements.' : 'Photo does not match the selected mission.'
        );

        return res.status(200).json(result);
    } catch (err) {
        console.error('verify-mission route error:', err);
        return res.status(500).json({
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'Could not complete AI image scan on server.'
        });
    }
}