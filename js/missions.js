const PENDING_MISSIONS_STORAGE_KEY = 'greenjourney_pending_mission_ids_v1';
const BASE_LEVEL_UP_XP = 40;
const LEVEL_UP_XP_STEP = 20;

let _pendingMissionsUnsubscribe = null;
let _lastPendingListenerKey = '';
let _authListenerAttached = false;
let _domLockObserverAttached = false;

function getXpRequiredForLevelUp(level = 1) {
    const lvl = Math.max(1, Math.floor(Number(level) || 1));
    return BASE_LEVEL_UP_XP + (lvl - 1) * LEVEL_UP_XP_STEP;
}

function getCumulativeXpForLevel(targetLevel = 1) {
    const lvl = Math.max(1, Math.floor(Number(targetLevel) || 1));
    let total = 0;
    for (let l = 1; l < lvl; l++) {
        total += getXpRequiredForLevelUp(l);
    }
    return total;
}

function computeLevelFromTotalXp(totalXp = 0) {
    let xp = Math.max(0, Number(totalXp) || 0);
    let level = 1;
    let needed = getXpRequiredForLevelUp(level);

    while (xp >= needed) {
        xp -= needed;
        level += 1;
        needed = getXpRequiredForLevelUp(level);
    }

    return {
        level,
        xpIntoLevel: xp,
        xpForNextLevel: needed,
        nextLevelTotalXp: getCumulativeXpForLevel(level + 1)
    };
}

function normalizeMissionId(id) {
    return id === undefined || id === null ? '' : String(id).trim();
}

function getLocalPendingMissionIds() {
    try {
        const raw = localStorage.getItem(PENDING_MISSIONS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.map(normalizeMissionId).filter(Boolean) : [];
    } catch (_) {
        return [];
    }
}

function saveLocalPendingMissionIds(ids) {
    try {
        const clean = [...new Set(ids.map(normalizeMissionId).filter(Boolean))];
        localStorage.setItem(PENDING_MISSIONS_STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
}

function getAllPendingMissionIds() {
    const set = new Set(getLocalPendingMissionIds());

    if (typeof window !== 'undefined' && Array.isArray(window.state?.pendingMissions)) {
        window.state.pendingMissions.forEach(id => {
            const norm = normalizeMissionId(id);
            if (norm) set.add(norm);
        });
    }

    if (typeof state !== 'undefined' && state && Array.isArray(state.pendingMissions)) {
        state.pendingMissions.forEach(id => {
            const norm = normalizeMissionId(id);
            if (norm) set.add(norm);
        });
    }

    return [...set];
}

function lockAllPendingMissionCardsInDom() {
    const pendingIds = getAllPendingMissionIds();
    if (!pendingIds.length) return;

    const pendingButtonHtml = `
        <button type="button" disabled aria-disabled="true"
            class="w-full py-2 bg-slate-100 text-amber-700 font-semibold rounded-lg text-xs cursor-not-allowed pointer-events-none select-none">
            <i class="fa-solid fa-clock text-amber-600 mr-1.5"></i> Pending Admin Review
        </button>
    `;

    pendingIds.forEach((idStr) => {
        const inputs = document.querySelectorAll(
            `input[type="file"][onchange*="handlePhotoMission(${idStr},"], input[type="file"][onchange*="handlePhotoMission('${idStr}',"], input[type="file"][onchange*="handlePartnerPhotoMission(${idStr},"], input[type="file"][onchange*="handlePartnerPhotoMission('${idStr}',"]`
        );

        inputs.forEach((fileInput) => {
            const actionContainer = fileInput.closest('[id^="partner-single-upload-"], [id^="partner-dual-upload-"]') || fileInput.closest('label');
            if (actionContainer && actionContainer.parentElement) {
                actionContainer.parentElement.innerHTML = pendingButtonHtml;
            }
        });
    });
}

function applyPendingMissionIds(ids = [], shouldRender = true) {
    const normalized = [...new Set((ids || []).map(normalizeMissionId).filter(Boolean))];

    if (!window.state) window.state = {};
    window.state.pendingMissions = normalized;

    if (typeof state !== 'undefined' && state && state !== window.state) {
        state.pendingMissions = normalized;
    }

    saveLocalPendingMissionIds(normalized);

    if (shouldRender && typeof renderMissions === 'function') {
        renderMissions();
    }

    lockAllPendingMissionCardsInDom();
}

function markMissionPendingApproval(missionId) {
    const idStr = normalizeMissionId(missionId);
    if (!idStr) return;

    const current = new Set([...getAllPendingMissionIds(), idStr]);
    applyPendingMissionIds([...current], true);
}

function clearPendingMissionApproval(missionId) {
    const idStr = normalizeMissionId(missionId);
    if (!idStr) return;

    const current = new Set(getAllPendingMissionIds());
    current.delete(idStr);
    applyPendingMissionIds([...current], true);
}

function syncPendingMissionsFromState(pendingIds = []) {
    applyPendingMissionIds(pendingIds, true);
}

function isMissionPendingApproval(missionId) {
    const idStr = normalizeMissionId(missionId);
    if (!idStr) return false;
    return getAllPendingMissionIds().includes(idStr);
}

function getCurrentUserIdentity() {
    const user = (typeof state !== 'undefined' && state?.currentUser)
        ? state.currentUser
        : (window.state?.currentUser || {});

    const authObj = typeof firebaseAuth !== 'undefined'
        ? firebaseAuth
        : (window.firebaseAuth || null);

    const uid = normalizeMissionId(
        user.uid || authObj?.currentUser?.uid || ''
    );
    const email = String(
        user.email || authObj?.currentUser?.email || ''
    ).trim().toLowerCase();

    return { uid, email };
}

function attachPendingAuthListener() {
    if (_authListenerAttached) return;
    const authObj = typeof firebaseAuth !== 'undefined'
        ? firebaseAuth
        : (window.firebaseAuth || null);

    if (authObj && typeof authObj.onAuthStateChanged === 'function') {
        _authListenerAttached = true;
        authObj.onAuthStateChanged(() => {
            refreshUserPendingMissionsFromFirestore();
        });
    }
}

function startPendingMissionsListener() {
    attachPendingAuthListener();

    const db = typeof firebaseDb !== 'undefined'
        ? firebaseDb
        : (window.firebaseDb || null);
    if (!db) return;

    const { uid, email } = getCurrentUserIdentity();
    const listenerKey = `${uid}|${email}`;
    if (!uid && !email) return;
    if (listenerKey === _lastPendingListenerKey && typeof _pendingMissionsUnsubscribe === 'function') {
        return;
    }

    if (typeof _pendingMissionsUnsubscribe === 'function') {
        _pendingMissionsUnsubscribe();
        _pendingMissionsUnsubscribe = null;
    }

    _lastPendingListenerKey = listenerKey;

    _pendingMissionsUnsubscribe = db.collection('missionVerifications')
        .where('status', '==', 'pending_admin')
        .onSnapshot((snap) => {
            const pendingIds = [];
            snap.forEach((doc) => {
                const data = doc.data() || {};
                const docUid = normalizeMissionId(data.userUid || data.userId);
                const docEmail = String(data.userEmail || '').trim().toLowerCase();
                const matchesUser = (uid && docUid === uid) || (email && docEmail === email);

                if (matchesUser && data.missionId !== undefined && data.missionId !== null) {
                    pendingIds.push(data.missionId);
                }
            });

            applyPendingMissionIds(pendingIds, true);
        }, (err) => {
            console.warn('Pending missions snapshot error:', err);
        });
}

async function refreshUserPendingMissionsFromFirestore() {
    startPendingMissionsListener();
    const db = typeof firebaseDb !== 'undefined'
        ? firebaseDb
        : (window.firebaseDb || null);
    if (!db) return;

    const { uid, email } = getCurrentUserIdentity();
    if (!uid && !email) return;

    try {
        const snap = await db.collection('missionVerifications')
            .where('status', '==', 'pending_admin')
            .get();

        const pendingIds = [];
        snap.forEach((doc) => {
            const data = doc.data() || {};
            const docUid = normalizeMissionId(data.userUid || data.userId);
            const docEmail = String(data.userEmail || '').trim().toLowerCase();
            const matchesUser = (uid && docUid === uid) || (email && docEmail === email);

            if (matchesUser && data.missionId !== undefined && data.missionId !== null) {
                pendingIds.push(data.missionId);
            }
        });

        applyPendingMissionIds(pendingIds, true);
    } catch (err) {
        console.warn('Could not sync pending missions from Firestore:', err);
    }
}

function attachPendingDomGuards() {
    if (_domLockObserverAttached) return;
    _domLockObserverAttached = true;

    document.addEventListener('click', (event) => {
        const target = event.target;
        if (!target) return;

        const input = target.matches?.('input[type="file"][onchange*="handlePhotoMission"]')
            ? target
            : target.closest?.('label')?.querySelector?.('input[type="file"][onchange*="handlePhotoMission"]');

        if (!input) return;

        const onchangeAttr = input.getAttribute('onchange') || '';
        const match = onchangeAttr.match(/handlePhotoMission\(\s*['"]?([^'",)]+)['"]?\s*,/);
        const missionId = match ? match[1] : '';

        if (missionId && isMissionPendingApproval(missionId)) {
            event.preventDefault();
            event.stopPropagation();
            input.value = '';
            lockAllPendingMissionCardsInDom();
        }
    }, true);

    if (document.body && typeof MutationObserver !== 'undefined') {
        const observer = new MutationObserver(() => {
            lockAllPendingMissionCardsInDom();
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }
}

function calculateLevel() {
    const safeXp = Math.max(0, Number(state.xp || 0));
    const progress = computeLevelFromTotalXp(safeXp);

    state.level = progress.level;
    const xpRemaining = Math.max(0, progress.xpForNextLevel - progress.xpIntoLevel);
    const percentage = progress.xpForNextLevel > 0
        ? (progress.xpIntoLevel / progress.xpForNextLevel) * 100
        : 0;

    document.getElementById('user-xp').textContent = `${progress.xpIntoLevel} / ${progress.xpForNextLevel}`;
    document.getElementById('user-level').textContent = `Lvl ${state.level}`;
    document.getElementById('streak-count').textContent = state.streak;
    document.getElementById('xp-bar').style.width = `${Math.min(100, Math.max(0, percentage))}%`;
    document.getElementById('xp-percent-text').textContent = `${xpRemaining} XP more to Level ${state.level + 1}`;

    const fallbackName = state.currentUser && state.currentUser.email
        ? state.currentUser.email.split('@')[0]
        : 'Explorer';
    const nickname = state.currentUser
        ? (state.currentUser.nickname || state.currentUser.username || fallbackName)
        : 'Khair';
    const currentTitle = state.activeTitle || 'Seedling Starter';

    const greetingEl = document.getElementById('header-user-greeting');
    if (greetingEl) {
        greetingEl.innerHTML = `<span class="font-semibold text-white">${nickname}</span> <span class="inline-block ml-1.5 px-2 py-0.5 text-[10px] font-bold bg-emerald-800/70 text-emerald-100 rounded-full align-middle">${currentTitle}</span>`;
    }
}

const MISSION_DESCRIPTIONS = {
    'recycle right': 'Snap a photo of clean, sorted recyclables (paper, plastic, glass, or cans) at a recycling bin or drop-off point.',
    'bring your own bottle': 'Take a picture of your reusable water bottle or tumbler instead of a single-use cup or disposable bottle.',
    'pedal or walk': 'Capture a quick photo of your walk or bike ride outdoors while commuting or getting around.',
    'plant & grow': 'Snap a photo of a potted plant, sapling, garden bed, or plant care/watering you just did.',
    'ride public transit': 'Take a photo of your bus, train/transit ride, or pass instead of driving solo.',
    'save energy': 'Capture a photo of switched-off lights/appliances when leaving a room or using natural light.',
    'reuse & repair': 'Snap a photo of an item you repaired, mended, or repurposed instead of throwing it away.',
    'litter pick-up': 'Team up with your friend partner and snap a photo of collected litter or trash bags during a clean-up.',
    'plant-based meal': 'Take a photo of your meat-free, plant-based meal enjoyed with your selected friend partner.',
    'reusable bag': 'Capture a photo of you and your friend partner using a reusable tote or shopping bag instead of plastic bags.'
};

async function getImageSha256(file) {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

function getImageAverageHash(file) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);

        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = 8;
                canvas.height = 8;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, 8, 8);

                const data = ctx.getImageData(0, 0, 8, 8).data;
                const grays = [];
                let sum = 0;

                for (let i = 0; i < data.length; i += 4) {
                    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
                    grays.push(gray);
                    sum += gray;
                }

                const avg = sum / grays.length;
                const bits = grays.map(g => (g >= avg ? '1' : '0')).join('');
                URL.revokeObjectURL(url);
                resolve(bits);
            } catch (err) {
                URL.revokeObjectURL(url);
                reject(err);
            }
        };

        img.onerror = err => {
            URL.revokeObjectURL(url);
            reject(err);
        };

        img.src = url;
    });
}

function getHammingDistance(hashA, hashB) {
    if (!hashA || !hashB || hashA.length !== hashB.length) return 999;
    let diff = 0;
    for (let i = 0; i < hashA.length; i++) {
        if (hashA[i] !== hashB[i]) diff++;
    }
    return diff;
}

async function checkDuplicatePhoto(file) {
    if (!state.currentUser) {
        return { isDuplicate: false, sha256: '', aHash: '' };
    }

    if (!Array.isArray(state.currentUser.usedPhotoHashes)) {
        state.currentUser.usedPhotoHashes = [];
    }

    const sha256 = await getImageSha256(file);
    const aHash = await getImageAverageHash(file);

    for (const entry of state.currentUser.usedPhotoHashes) {
        if (entry.sha256 === sha256) {
            return {
                isDuplicate: true,
                reason: "You already submitted this exact photo earlier. Please take a fresh photo for today's mission!"
            };
        }

        const distance = getHammingDistance(entry.aHash, aHash);
        if (distance <= 6) {
            return {
                isDuplicate: true,
                reason: 'This photo looks almost identical to one you already submitted. Please snap a new photo!'
            };
        }
    }

    return { isDuplicate: false, sha256, aHash };
}

function recordVerifiedPhotoHash(sha256, aHash, missionId) {
    if (!state.currentUser || !sha256) return;
    if (!Array.isArray(state.currentUser.usedPhotoHashes)) {
        state.currentUser.usedPhotoHashes = [];
    }

    state.currentUser.usedPhotoHashes.push({
        sha256,
        aHash,
        missionId,
        date: typeof getLocalDateKey === 'function'
            ? getLocalDateKey()
            : new Date().toLocaleDateString('en-CA')
    });

    if (state.currentUser.usedPhotoHashes.length > 100) {
        state.currentUser.usedPhotoHashes = state.currentUser.usedPhotoHashes.slice(-100);
    }

    if (typeof saveData === 'function') {
        saveData();
    }
}

async function fileToBase64Data(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = err => reject(err);
        reader.readAsDataURL(file);
    });
}

function getGeminiApiKey() {
    const raw = typeof GEMINI_API_KEY !== 'undefined'
        ? GEMINI_API_KEY
        : (window.GEMINI_API_KEY || '');
    return String(raw || '').trim();
}

function getGeminiModel() {
    const raw = typeof GEMINI_MODEL !== 'undefined'
        ? GEMINI_MODEL
        : (window.GEMINI_MODEL || 'gemini-2.5-flash-lite');
    return String(raw || 'gemini-2.5-flash-lite').trim();
}

function parseGeminiJsonResponse(data, fallbackValidReason, fallbackInvalidReason) {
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

async function verifyMissionImage(file, mission, partnerName = '') {
    const apiKey = getGeminiApiKey();
    if (!apiKey || apiKey === 'GEMINI_API_KEY') {
        return {
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'AI scanner is not configured yet. Add your Gemini API key in js/config.js to verify mission photos.'
        };
    }

    const base64Data = await fileToBase64Data(file);

    const modeContext = mission.mode === 'partner'
        ? `This is a PARTNER mission with friend "${partnerName}".`
        : 'This is a SOLO mission.';

    const model = getGeminiModel();
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const promptText = `You are a strict sustainability verification AI for GreenJourney.
Selected mission: "${mission.title}" (Category: "${mission.category}"). ${modeContext}
Examine the uploaded image carefully:
1. Does the photo genuinely depict the user doing or showing clear, relevant real-world evidence of THIS specific mission ("${mission.title}")?
2. Reject photos of screens (phones, monitors, TVs with moire patterns, pixel grids, glare, or device/browser borders), downloaded stock photos/Google images, watermarks, memes, blank/blurry images, or photos that match a different mission instead.
3. Rate confidence from 0.0 to 1.0, and set "suspicious": true only if it looks like a downloaded/stock image, screenshot, or photo of a screen.
Reply ONLY in strict JSON without markdown fences: {"isValid": true, "confidence": 0.9, "suspicious": false, "reason": "concise explanation of what is seen and whether it matches the mission"}`;

    try {
        const res = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
                contents: [{
                    parts: [
                        { text: promptText },
                        { inline_data: { mime_type: file.type || 'image/jpeg', data: base64Data } }
                    ]
                }]
            })
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            return {
                isValid: false,
                confidence: 0,
                suspicious: false,
                reason: `AI verification failed (${res.status}): ${errText.slice(0, 180) || 'Check API key, referrers, or billing.'}`
            };
        }

        const data = await res.json();
        return parseGeminiJsonResponse(
            data,
            'Photo matches the mission.',
            'Photo does not match the selected mission.'
        );
    } catch (err) {
        console.error('Gemini verification error:', err);
        return {
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'Could not complete AI image scan. Please check your connection and try again.'
        };
    }
}

async function verifyPartnerMissionImages(files = [], mission, partnerName = '', proofMode = '1_photo') {
    const apiKey = getGeminiApiKey();
    if (!apiKey || apiKey === 'GEMINI_API_KEY') {
        return {
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'AI scanner is not configured yet. Add your Gemini API key in js/config.js to verify mission photos.'
        };
    }

    const parts = [];
    for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const b64 = await fileToBase64Data(f);
        parts.push({ text: `Image ${i + 1}:` });
        parts.push({ inline_data: { mime_type: f.type || 'image/jpeg', data: b64 } });
    }

    const modeInstructions = proofMode === '2_photos'
        ? `Proof mode: TWO SEPARATE SELFIES (Image 1 = current user's selfie, Image 2 = partner "${partnerName}"'s selfie).
Check BOTH images:
1. Does Image 1 show a real selfie containing a person's face AND clear real-world evidence of "${mission.title}" (${mission.category})?
2. Does Image 2 show a real selfie containing a person's face AND clear real-world evidence of "${mission.title}" (${mission.category})?
3. Reject if either image is missing a person/selfie, lacks clear evidence of "${mission.title}", or looks like a photo of a screen, downloaded stock/Google image, meme, or blurry/unrelated shot.`
        : `Proof mode: ONE SHARED SELFIE with partner "${partnerName}".
Check Image 1:
1. Does the photo clearly show TWO distinct people's faces together in a selfie?
2. Are both people clearly participating/posing with real-world evidence of "${mission.title}" (${mission.category}) visible in the photo (for example, holding collected litter/trash bags, reusable bags, or plant-based meal)?
3. Reject if fewer than two faces are visible, if there is no clear evidence of "${mission.title}", or if it looks like a photo of a screen, downloaded stock/Google image, meme, or blurry/unrelated shot.`;

    const model = getGeminiModel();
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const promptText = `You are a strict sustainability verification AI for GreenJourney.
Selected PARTNER mission: "${mission.title}" (Category: "${mission.category}").
${modeInstructions}
Rate confidence from 0.0 to 1.0, and set "suspicious": true if any image looks like a downloaded/stock image, screenshot, or photo of a screen.
Reply ONLY in strict JSON without markdown fences: {"isValid": true, "confidence": 0.9, "suspicious": false, "reason": "concise explanation of faces and mission evidence seen"}`;

    try {
        const res = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: promptText }, ...parts]
                }]
            })
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            return {
                isValid: false,
                confidence: 0,
                suspicious: false,
                reason: `AI verification failed (${res.status}): ${errText.slice(0, 180) || 'Check API key, referrers, or billing.'}`
            };
        }

        const data = await res.json();
        return parseGeminiJsonResponse(
            data,
            'Partner selfie proof matches the mission.',
            'Partner selfie proof does not meet mission requirements.'
        );
    } catch (err) {
        console.error('Partner Gemini verification error:', err);
        return {
            isValid: false,
            confidence: 0,
            suspicious: false,
            reason: 'Could not complete AI partner scan. Please check your connection and try again.'
        };
    }
}

async function compressImageForFirestore(file, maxWidth = 800, quality = 0.72) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                const scale = Math.min(1, maxWidth / img.width);
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = reject;
            img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

async function handlePhotoMission(id, inputEl) {
    if (isMissionPendingApproval(id)) {
        if (inputEl) inputEl.value = '';
        lockAllPendingMissionCardsInDom();
        return;
    }

    const file = inputEl?.files?.[0];
    if (!file) return;

    const mission = state.missions.find(m => normalizeMissionId(m.id) === normalizeMissionId(id));
    if (!mission) return;

    let partnerName = '';
    if (mission.mode === 'partner') {
        if (!state.friends.length) {
            alert('Partner missions are locked until you add a friend in the Friends tab.');
            inputEl.value = '';
            return;
        }
        const selectEl = document.getElementById(`partner-select-${id}`);
        partnerName = selectEl ? selectEl.value : '';
        if (!partnerName) {
            alert('Please select a friend from your friend list before submitting.');
            inputEl.value = '';
            return;
        }
    }

    showLoadingAnimation('Checking Photo & Scanning with AI...', `Checking if your picture is fresh and matches "${mission.title}".`);

    try {
        const photoCheck = await checkDuplicatePhoto(file);
        if (photoCheck.isDuplicate) {
            hideLoadingAnimation();
            alert(`Duplicate Photo Detected: ${photoCheck.reason}`);
            inputEl.value = '';
            return;
        }

        const result = await verifyMissionImage(file, mission, partnerName);
        const compressedDataUrl = await compressImageForFirestore(file);

        const aiAssessment = {
            hasRequiredSubject: result.isValid,
            isValid: result.isValid,
            confidence: result.confidence,
            suspicious: result.suspicious,
            reason: result.reason
        };

        const routing = typeof evaluatePhotoWithAiAndQueue === 'function'
            ? await evaluatePhotoWithAiAndQueue(mission, compressedDataUrl, aiAssessment)
            : {
                approvedNow: result.isValid && !result.suspicious && result.confidence >= 0.75,
                queuedForAdmin: result.isValid,
                rejectedByAi: !result.isValid,
                reason: result.reason
            };

        if (routing.rejectedByAi || (!routing.approvedNow && !routing.queuedForAdmin)) {
            hideLoadingAnimation();
            alert(`AI Check Failed: ${routing.reason || result.reason}\n\nPlease upload a picture that clearly matches "${mission.title}".`);
            inputEl.value = '';
            return;
        }

        if (routing.approvedNow) {
            recordVerifiedPhotoHash(photoCheck.sha256, photoCheck.aHash, mission.id);
            completeMission(mission.id);
            if (typeof syncMyXpToPublicLeaderboard === 'function') {
                await syncMyXpToPublicLeaderboard();
            }
            hideLoadingAnimation();
            inputEl.value = '';
            alert(`AI Verified: ${result.reason}\n\nYou earned +${mission.xp} XP immediately!`);
            return;
        }

        showLoadingAnimation('Submitting to Admin Queue...', 'Borderline/suspicious photo forwarded to Admin for review.');

        const db = typeof firebaseDb !== 'undefined'
            ? firebaseDb
            : (window.firebaseDb || null);

        if (!db) {
            hideLoadingAnimation();
            alert('Firebase is not connected, so the submission could not be sent to the Admin queue.');
            inputEl.value = '';
            return;
        }

        const user = state.currentUser || {};
        await db.collection('missionVerifications').add({
            missionId: mission.id,
            missionTitle: mission.title,
            missionCategory: mission.category || '',
            missionMode: mission.mode || 'solo',
            partnerName: partnerName || '',
            xp: Number(mission.xp) || 0,
            userUid: user.uid || (firebaseAuth?.currentUser?.uid || ''),
            userEmail: user.email || (firebaseAuth?.currentUser?.email || ''),
            userName: user.nickname || user.username || 'Explorer',
            imageDataUrl: compressedDataUrl,
            imageSha256: photoCheck.sha256,
            imageAHash: photoCheck.aHash,
            aiConfidence: routing.confidence ?? result.confidence,
            aiReason: result.reason,
            status: 'pending_admin',
            createdAt: new Date().toISOString()
        });

        recordVerifiedPhotoHash(photoCheck.sha256, photoCheck.aHash, mission.id);
        markMissionPendingApproval(mission.id);
        lockAllPendingMissionCardsInDom();
        hideLoadingAnimation();
        inputEl.value = '';
        alert(`AI Pre-Check Passed: ${result.reason}\n\nYour photo has been sent to the Admin Verification Queue. You will receive +${mission.xp} XP once approved!`);
    } catch (err) {
        hideLoadingAnimation();
        console.error('Photo mission error:', err);
        alert('Something went wrong while scanning or submitting your photo. Please try again.');
        inputEl.value = '';
    }
}

async function handlePartnerPhotoMission(id, proofMode = '1_photo', file1 = null, file2 = null, inputEl1 = null, inputEl2 = null) {
    if (isMissionPendingApproval(id)) {
        if (inputEl1) inputEl1.value = '';
        if (inputEl2) inputEl2.value = '';
        lockAllPendingMissionCardsInDom();
        return;
    }

    const mission = state.missions.find(m => normalizeMissionId(m.id) === normalizeMissionId(id));
    if (!mission) return;

    if (!state.friends.length) {
        alert('Partner missions are locked until you add a friend in the Friends tab.');
        return;
    }

    const selectEl = document.getElementById(`partner-select-${id}`);
    const partnerName = selectEl ? selectEl.value : '';
    if (!partnerName) {
        alert('Please select a friend partner before submitting.');
        return;
    }

    const selectedFiles = proofMode === '2_photos'
        ? [file1, file2].filter(Boolean)
        : [file1].filter(Boolean);

    if (proofMode === '2_photos' && selectedFiles.length < 2) {
        alert("Please upload both Photo 1 (your selfie) and Photo 2 (your partner's selfie).");
        return;
    }
    if (proofMode !== '2_photos' && selectedFiles.length < 1) {
        alert('Please upload a shared selfie showing both faces with the mission activity.');
        return;
    }

    showLoadingAnimation('Checking Partner Selfies with AI...', `Verifying ${proofMode === '2_photos' ? 'both selfies' : 'shared selfie'} for "${mission.title}" with ${partnerName}.`);

    const clearDualCache = () => {
        if (typeof partnerDualFilesMap !== 'undefined') {
            partnerDualFilesMap.delete(`${id}-1`);
            partnerDualFilesMap.delete(`${id}-2`);
        }
        const lbl1 = document.getElementById(`partner-file-label-1-${id}`);
        const lbl2 = document.getElementById(`partner-file-label-2-${id}`);
        if (lbl1) lbl1.textContent = '1. Your Selfie with Mission';
        if (lbl2) lbl2.textContent = "2. Partner's Selfie with Mission";
    };

    try {
        const hashRecords = [];
        for (let idx = 0; idx < selectedFiles.length; idx++) {
            const f = selectedFiles[idx];
            const dup = await checkDuplicatePhoto(f);
            if (dup.isDuplicate) {
                hideLoadingAnimation();
                alert(`Duplicate Photo Detected (Photo ${idx + 1}): ${dup.reason}`);
                if (inputEl1) inputEl1.value = '';
                if (inputEl2) inputEl2.value = '';
                return;
            }
            if (hashRecords.some(h => h.sha256 === dup.sha256 || getHammingDistance(h.aHash, dup.aHash) <= 4)) {
                hideLoadingAnimation();
                alert('Photo 1 and Photo 2 look too similar or identical. Please upload two distinct selfies.');
                if (inputEl1) inputEl1.value = '';
                if (inputEl2) inputEl2.value = '';
                return;
            }
            hashRecords.push({ sha256: dup.sha256, aHash: dup.aHash });
        }

        const result = await verifyPartnerMissionImages(selectedFiles, mission, partnerName, proofMode);
        const compressed1 = await compressImageForFirestore(selectedFiles[0]);
        const compressed2 = selectedFiles[1] ? await compressImageForFirestore(selectedFiles[1]) : '';

        const aiAssessment = {
            hasRequiredSubject: result.isValid,
            isValid: result.isValid,
            confidence: result.confidence,
            suspicious: result.suspicious,
            reason: result.reason
        };

        const routing = typeof evaluatePhotoWithAiAndQueue === 'function'
            ? await evaluatePhotoWithAiAndQueue(mission, compressed1, aiAssessment)
            : {
                approvedNow: result.isValid && !result.suspicious && result.confidence >= 0.75,
                queuedForAdmin: result.isValid,
                rejectedByAi: !result.isValid,
                reason: result.reason
            };

        if (routing.rejectedByAi || (!routing.approvedNow && !routing.queuedForAdmin)) {
            hideLoadingAnimation();
            alert(`Partner AI Check Failed: ${routing.reason || result.reason}\n\nMake sure your ${proofMode === '2_photos' ? '2 selfies' : 'shared selfie with both faces'} clearly shows "${mission.title}" with ${partnerName}.`);
            if (inputEl1) inputEl1.value = '';
            if (inputEl2) inputEl2.value = '';
            return;
        }

        if (routing.approvedNow) {
            hashRecords.forEach(h => recordVerifiedPhotoHash(h.sha256, h.aHash, mission.id));
            completeMission(mission.id);
            if (typeof syncMyXpToPublicLeaderboard === 'function') {
                await syncMyXpToPublicLeaderboard();
            }
            hideLoadingAnimation();
            if (inputEl1) inputEl1.value = '';
            if (inputEl2) inputEl2.value = '';
            clearDualCache();
            alert(`Partner Proof Verified: ${result.reason}\n\nYou and ${partnerName} completed "${mission.title}" and you earned +${mission.xp} XP!`);
            return;
        }

        showLoadingAnimation('Submitting to Admin Queue...', 'Borderline/suspicious partner proof forwarded to Admin for review.');

        const db = typeof firebaseDb !== 'undefined'
            ? firebaseDb
            : (window.firebaseDb || null);

        if (!db) {
            hideLoadingAnimation();
            alert('Firebase is not connected, so the submission could not be sent to the Admin queue.');
            return;
        }

        const user = state.currentUser || {};
        await db.collection('missionVerifications').add({
            missionId: mission.id,
            missionTitle: mission.title,
            missionCategory: mission.category || '',
            missionMode: 'partner',
            partnerName,
            partnerProofMode: proofMode,
            xp: Number(mission.xp) || 0,
            userUid: user.uid || (firebaseAuth?.currentUser?.uid || ''),
            userEmail: user.email || (firebaseAuth?.currentUser?.email || ''),
            userName: user.nickname || user.username || 'Explorer',
            imageDataUrl: compressed1,
            secondaryImageDataUrl: compressed2,
            imageSha256: hashRecords[0]?.sha256 || '',
            imageAHash: hashRecords[0]?.aHash || '',
            secondaryImageSha256: hashRecords[1]?.sha256 || '',
            secondaryImageAHash: hashRecords[1]?.aHash || '',
            aiConfidence: routing.confidence ?? result.confidence,
            aiReason: result.reason,
            status: 'pending_admin',
            createdAt: new Date().toISOString()
        });

        hashRecords.forEach(h => recordVerifiedPhotoHash(h.sha256, h.aHash, mission.id));
        markMissionPendingApproval(mission.id);
        lockAllPendingMissionCardsInDom();
        hideLoadingAnimation();
        if (inputEl1) inputEl1.value = '';
        if (inputEl2) inputEl2.value = '';
        clearDualCache();
        alert(`Partner AI Pre-Check Passed: ${result.reason}\n\nSent to the Admin Verification Queue. You will receive +${mission.xp} XP once approved!`);
    } catch (err) {
        hideLoadingAnimation();
        console.error('Partner photo mission error:', err);
        alert('Something went wrong while scanning your partner photo(s). Please try again.');
        if (inputEl1) inputEl1.value = '';
        if (inputEl2) inputEl2.value = '';
    }
}

function getMissionDescription(mission = {}) {
    if (mission.description && String(mission.description).trim()) {
        return String(mission.description).trim();
    }
    const key = String(mission.title || mission.name || '').trim().toLowerCase();
    return MISSION_DESCRIPTIONS[key] || 'Take a clear photo showing you completing this eco-friendly mission before submitting for AI scan.';
}

function completeMission(id) {
    if (state.completedMissions.some(itemId => normalizeMissionId(itemId) === normalizeMissionId(id))) return;
    const mission = state.missions.find(m => normalizeMissionId(m.id) === normalizeMissionId(id));
    if (!mission) return;

    clearPendingMissionApproval(id);
    state.completedMissions.push(id);
    state.xp += mission.xp;

    const currentLifetime = typeof getLifetimeMissionCount === 'function'
        ? getLifetimeMissionCount(state)
        : Math.max(Number(state.totalMissionsCompleted || 0), state.completedMissions.length - 1);
    const nextLifetime = Math.max(currentLifetime + 1, state.completedMissions.length);
    state.totalMissionsCompleted = nextLifetime;
    if (state.currentUser) {
        state.currentUser.totalMissionsCompleted = nextLifetime;
    }

    saveData();
    calculateLevel();
    renderMissions();
    renderCharacters();
    renderLeaderboard();
    renderProfile();
}

window.addEventListener('DOMContentLoaded', () => {
    attachPendingDomGuards();
    attachPendingAuthListener();
    lockAllPendingMissionCardsInDom();
    setTimeout(() => {
        refreshUserPendingMissionsFromFirestore();
        lockAllPendingMissionCardsInDom();
    }, 300);
    setTimeout(() => {
        refreshUserPendingMissionsFromFirestore();
        lockAllPendingMissionCardsInDom();
    }, 1500);
});