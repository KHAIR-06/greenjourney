// ==========================================
// ADMIN LOGIN, AI GATEWAY & VERIFICATION QUEUE
// ==========================================

const ADMIN_CREDENTIALS = {
    username: 'admin@1'
};

const VERIFICATION_STORAGE_KEY = 'greenjourney_pending_verifications_v1';
const USER_SECTION_IDS = [
    'content-missions',
    'content-collection',
    'content-friends',
    'content-leaderboard',
    'content-profile'
];

let adminQueueUnsubscribe = null;
let _adminNavLockInstalled = false;

function getActiveStateObj() {
    if (window.state && typeof window.state === 'object') return window.state;
    if (typeof state !== 'undefined' && state && typeof state === 'object') return state;
    return null;
}

function isAdminSession() {
    const st = getActiveStateObj();
    if (!st) return false;

    if (st.isAdmin === true) return true;

    const u = st.currentUser;
    if (!u || typeof u !== 'object') return false;

    const role = String(u.role || '').trim().toLowerCase();
    return role === 'admin' || u.isAdmin === true;
}

function hideElementOrCard(el, shouldHide) {
    if (!el || el.closest('#content-admin')) return;

    const cardWrapper = el.closest('header > div, main > div, [class*="rounded-2xl"], [class*="rounded-xl"], [class*="rounded-full"]');
    const target = (cardWrapper && cardWrapper !== document.body && cardWrapper.tagName !== 'MAIN' && cardWrapper.tagName !== 'HEADER' && !cardWrapper.contains(document.getElementById('content-admin')))
        ? cardWrapper
        : el;

    target.classList.toggle('hidden', shouldHide);
    target.style.display = shouldHide ? 'none' : '';
}

function setAdminLevelProgressHidden(shouldHide) {
    const selectors = [
        '#xp-progress-bar',
        '#level-progress-bar',
        '#header-level-progress',
        '#header-xp-bar',
        '#user-level-progress',
        '[id*="level-progress"]',
        '[id*="xp-progress"]',
        '[data-level-progress]'
    ];

    document.querySelectorAll(selectors.join(', ')).forEach((el) => {
        hideElementOrCard(el, shouldHide);
    });

    const scopeRoot = document.getElementById('app-view') || document.body;
    if (!scopeRoot) return;

    const walker = document.createTreeWalker(scopeRoot, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode();
    while (node) {
        if (!node.closest('#content-admin') && node.children.length === 0) {
            const txt = (node.textContent || '').trim();
            if (
                /^level progress$/i.test(txt) ||
                /\bxp more to level\b/i.test(txt) ||
                /\bxp:\s*\d+\s*\/\s*\d+/i.test(txt) ||
                (/\blvl\s*\d+\b/i.test(txt) && txt.length < 25) ||
                (/\bdays\b/i.test(txt) && txt.length < 20)
            ) {
                hideElementOrCard(node, shouldHide);
            }
        }
        node = walker.nextNode();
    }
}

function clearAdminSessionView() {
    const st = getActiveStateObj();
    if (st) {
        st.isAdmin = false;
        if (st.currentUser && String(st.currentUser.role || '').trim().toLowerCase() === 'admin') {
            st.currentUser.role = 'user';
            st.currentUser.isAdmin = false;
        }
    }

    if (typeof adminQueueUnsubscribe === 'function') {
        adminQueueUnsubscribe();
        adminQueueUnsubscribe = null;
    }

    const adminSec = document.getElementById('content-admin');
    if (adminSec) adminSec.classList.add('hidden');

    const tabBar = document.getElementById('dashboard-tab-bar');
    if (tabBar) tabBar.classList.remove('hidden');

    setAdminLevelProgressHidden(false);
}

function getFirestoreDbSafe() {
    if (typeof firebaseDb !== 'undefined' && firebaseDb) return firebaseDb;
    if (typeof window !== 'undefined' && window.firebaseDb) return window.firebaseDb;
    if (typeof firebase !== 'undefined' && typeof firebase.firestore === 'function') {
        try {
            return firebase.firestore();
        } catch (_) {
            return null;
        }
    }
    return null;
}

function isFirestoreReady() {
    const db = getFirestoreDbSafe();
    if (!db) return false;
    if (typeof isFirebaseConfigured !== 'undefined') {
        return Boolean(isFirebaseConfigured);
    }
    return true;
}

function showAdminAlert(message, isError = false) {
    const box = document.getElementById('admin-alert');
    if (!box) return;
    box.textContent = message;
    box.classList.remove('hidden', 'bg-red-100', 'text-red-700', 'bg-emerald-100', 'text-emerald-700');
    box.classList.add(
        isError ? 'bg-red-100' : 'bg-emerald-100',
        isError ? 'text-red-700' : 'text-emerald-700'
    );
}

function getLocalVerificationQueue() {
    try {
        const raw = localStorage.getItem(VERIFICATION_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function saveLocalVerificationQueue(items) {
    try {
        localStorage.setItem(VERIFICATION_STORAGE_KEY, JSON.stringify(items));
    } catch (err) {
        console.warn('Could not persist local verification queue:', err);
    }
}

function ensureAdminDomElements() {
    let adminSection = document.getElementById('content-admin');
    const mainEl = document.querySelector('#app-view main') || document.querySelector('main');

    if (!adminSection && mainEl) {
        adminSection = document.createElement('section');
        adminSection.id = 'content-admin';
        adminSection.className = 'hidden space-y-4 bg-white rounded-2xl border border-slate-200 p-6';
        adminSection.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <div>
                    <h2 class="text-lg font-extrabold text-slate-800">Admin Verification Console</h2>
                    <p class="text-xs text-slate-500">Review AI-filtered mission photos and approve XP rewards.</p>
                </div>
                <button type="button" onclick="syncAdminVerificationQueue()" class="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg">
                    Refresh Queue
                </button>
            </div>
            <div id="admin-alert" class="hidden text-xs font-medium p-3 rounded-lg"></div>
            <div id="admin-queue-list" class="space-y-3"></div>
        `;
        mainEl.appendChild(adminSection);
    }

    if (adminSection && !document.getElementById('admin-queue-list')) {
        const queueDiv = document.createElement('div');
        queueDiv.id = 'admin-queue-list';
        queueDiv.className = 'space-y-3 mt-3';
        adminSection.appendChild(queueDiv);
    }

    return {
        adminSection,
        listEl: document.getElementById('admin-queue-list')
    };
}

function applyAdminConsoleLayout() {
    if (!isAdminSession()) {
        clearAdminSessionView();
        return;
    }

    const starterView = document.getElementById('starter-view');
    const authModal = document.getElementById('auth-modal');
    const appView = document.getElementById('app-view');
    if (starterView) starterView.classList.add('hidden');
    if (authModal) authModal.classList.add('hidden');
    if (appView) {
        appView.classList.remove('hidden');
        appView.classList.add('flex');
    }

    const tabBar = document.getElementById('dashboard-tab-bar');
    if (tabBar) tabBar.classList.add('hidden');

    USER_SECTION_IDS.forEach((secId) => {
        const el = document.getElementById(secId);
        if (el) el.classList.add('hidden');
    });

    setAdminLevelProgressHidden(true);

    const { adminSection } = ensureAdminDomElements();
    if (adminSection) adminSection.classList.remove('hidden');

    const greeting = document.getElementById('header-user-greeting');
    if (greeting) greeting.textContent = 'Admin Verification Console • admin@1';

    const avatarFallback = document.getElementById('header-avatar-fallback');
    const avatarImg = document.getElementById('header-avatar-img');
    if (avatarImg) avatarImg.classList.add('hidden');
    if (avatarFallback) avatarFallback.classList.add('hidden');
}

function installAdminNavigationLock() {
    if (_adminNavLockInstalled) return;
    _adminNavLockInstalled = true;

    document.addEventListener('click', (event) => {
        if (!isAdminSession()) return;

        const target = event.target;
        if (!target || typeof target.closest !== 'function') return;

        if (target.closest('#content-admin')) return;

        const clickedNavOrProfile = target.closest(
            '#header-avatar-img, #header-avatar-fallback, #header-avatar-btn, #brand-logo, #greenjourney-logo, [onclick*="openProfile"], [onclick*="showProfile"], [onclick*="switchTab"], [onclick*="goHome"], [onclick*="showStarter"]'
        );

        const headerBrand = target.closest('header a, header button, nav a, nav button');
        const isBrandClick = Boolean(
            headerBrand && /greenjourney/i.test(headerBrand.textContent || '')
        );

        if (clickedNavOrProfile || isBrandClick) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            applyAdminConsoleLayout();
        }
    }, true);
}

/**
 * Call this from your mission photo scanner:
 * - Clear fail or low confidence (< 0.50) -> rejects immediately ({ rejectedByAi: true })
 * - High confidence (>= 0.75) & not suspicious -> auto-approves ({ approvedNow: true })
 * - Gray-area confidence (0.50–0.74) or suspicious image -> queues for Admin ({ queuedForAdmin: true })
 */
async function evaluatePhotoWithAiAndQueue(mission, imageDataUrl, aiAssessment = {}) {
    console.log('[AI Verify Input]', {
        missionId: mission?.id,
        missionTitle: mission?.title,
        aiAssessment
    });

    const hasRequiredSubject = aiAssessment.hasRequiredSubject !== false && aiAssessment.isValid !== false;
    const isSuspicious = Boolean(aiAssessment.suspicious || aiAssessment.isDownloadedOrScreenshot);

    const defaultConfidence = hasRequiredSubject && !isSuspicious ? 0.85 : 0.4;
    const confidence = typeof aiAssessment.confidence === 'number'
        ? aiAssessment.confidence
        : defaultConfidence;

    const highConfidenceThreshold = 0.75;
    const lowConfidenceThreshold = 0.50;

    const reason = aiAssessment.reason || (!hasRequiredSubject
        ? 'AI did not detect the required mission subject in the photo.'
        : isSuspicious
            ? 'Image shows signs of a downloaded/screenshot file; sent to admin for double-check.'
            : confidence >= highConfidenceThreshold
                ? 'High-confidence mission match verified automatically.'
                : 'Moderate AI confidence; forwarded to admin for double-check.');

    if (!hasRequiredSubject || confidence < lowConfidenceThreshold) {
        return {
            approvedNow: false,
            queuedForAdmin: false,
            rejectedByAi: true,
            confidence,
            reason
        };
    }

    if (confidence >= highConfidenceThreshold && !isSuspicious) {
        return {
            approvedNow: true,
            queuedForAdmin: false,
            rejectedByAi: false,
            confidence,
            reason
        };
    }

    const user = (window.state && window.state.currentUser) || {};
    const xpValue = Number(mission?.xp ?? mission?.xpReward ?? 20);
    const displayName = user.nickname || user.username || (user.email ? user.email.split('@')[0] : 'Eco Explorer');

    const record = {
        id: `ver_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        userId: user.uid || null,
        userEmail: user.email || '',
        username: (user.username || user.email || 'student').toLowerCase(),
        userName: displayName,
        nickname: displayName,
        missionId: mission?.id ?? mission?.title ?? 'mission',
        missionTitle: mission?.title || mission?.name || 'Daily Green Mission',
        missionCategory: mission?.category || '',
        missionType: mission?.mode || mission?.type || (mission?.isPartner ? 'partner' : 'solo'),
        partnerName: mission?.partnerName || '',
        xp: xpValue,
        xpReward: xpValue,
        imageDataUrl: imageDataUrl || '',
        aiConfidence: confidence,
        aiReason: reason,
        aiNote: reason,
        status: 'pending_admin',
        createdAt: new Date().toISOString()
    };

    const db = getFirestoreDbSafe();
    if (isFirestoreReady() && db) {
        try {
            const docRef = await db.collection('missionVerifications').add(record);
            record.id = docRef.id;
        } catch (err) {
            console.warn('Firestore queue write fallback to local storage:', err);
            const current = getLocalVerificationQueue();
            current.unshift(record);
            saveLocalVerificationQueue(current);
        }
    } else {
        const current = getLocalVerificationQueue();
        current.unshift(record);
        saveLocalVerificationQueue(current);
    }

    return {
        approvedNow: false,
        queuedForAdmin: true,
        rejectedByAi: false,
        confidence,
        record,
        reason: 'Borderline/suspicious photo sent to Admin Queue for review.'
    };
}

function activateAdminDashboardView() {
    if (!window.state) window.state = {};
    window.state.isAdmin = true;
    window.state.currentUser = {
        ...(window.state.currentUser || {}),
        uid: window.state.currentUser?.uid || 'admin_account_1',
        username: ADMIN_CREDENTIALS.username,
        nickname: window.state.currentUser?.nickname || 'System Admin',
        role: 'admin',
        isAdmin: true,
        activeTitle: 'Verifier Admin'
    };

    if (typeof state !== 'undefined' && state && state !== window.state) {
        state.isAdmin = true;
        state.currentUser = window.state.currentUser;
    }

    applyAdminConsoleLayout();
    installAdminNavigationLock();
    syncAdminVerificationQueue();
    subscribeAdminVerificationQueue();
}

function renderAdminQueueItems(firestoreItems = []) {
    if (!isAdminSession()) {
        clearAdminSessionView();
        return;
    }

    const { adminSection, listEl } = ensureAdminDomElements();
    if (adminSection) adminSection.classList.remove('hidden');
    if (!listEl) return;

    const isPending = (item) => {
        const st = String(item.status || 'pending_admin').toLowerCase();
        return st === 'pending_admin' || st === 'pending';
    };

    const items = firestoreItems.filter(isPending);
    const localPending = getLocalVerificationQueue().filter(isPending);
    const seenIds = new Set(items.map(i => i.id));

    for (const localItem of localPending) {
        if (!seenIds.has(localItem.id)) {
            items.push(localItem);
        }
    }

    const badgeEl = document.getElementById('admin-pending-badge');
    if (badgeEl) {
        badgeEl.textContent = `${items.length} Pending Review`;
    }

    if (!items.length) {
        listEl.innerHTML = '<p class="text-xs text-slate-500">No pending photo verifications right now.</p>';
        return;
    }

    items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    listEl.innerHTML = items.map((item) => {
        const xpVal = Number(item.xp ?? item.xpReward ?? 20);
        const authorName = item.userName || item.nickname || item.username || 'Eco Explorer';
        const authorMeta = item.userEmail ? ` (${item.userEmail})` : '';
        const partnerText = item.partnerName ? ` • Partner: ${item.partnerName}` : '';
        const modeText = item.partnerProofMode === '2_photos' ? ' • 2 Separate Selfies' : item.partnerProofMode === '1_photo' ? ' • 1 Shared Selfie' : '';
        const noteText = item.aiReason || item.aiNote || 'Passed AI pre-check';

        const proofImagesHtml = item.imageDataUrl && item.secondaryImageDataUrl
            ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                 <img src="${item.imageDataUrl}" alt="Photo 1 proof" class="w-full max-h-56 object-contain rounded-lg border border-slate-200 bg-white">
                 <img src="${item.secondaryImageDataUrl}" alt="Photo 2 proof" class="w-full max-h-56 object-contain rounded-lg border border-slate-200 bg-white">
               </div>`
            : item.imageDataUrl
                ? `<img src="${item.imageDataUrl}" alt="Submitted proof" class="w-full max-h-64 object-contain rounded-lg border border-slate-200 bg-white">`
                : '';

        return `
            <div class="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
                <div class="flex items-center justify-between gap-2">
                    <div>
                        <p class="text-sm font-bold text-slate-800">${item.missionTitle || 'Mission'} <span class="text-emerald-700">(+${xpVal} XP)</span></p>
                        <p class="text-xs text-slate-500">By ${authorName}${authorMeta}${partnerText}${modeText}</p>
                    </div>
                    <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Pending Admin</span>
                </div>
                ${proofImagesHtml}
                <p class="text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200"><strong>AI Note:</strong> ${noteText}</p>
                <div class="flex gap-2">
                    <button type="button" onclick="reviewMissionSubmission('${item.id}', true)" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg">Approve &amp; Award XP</button>
                    <button type="button" onclick="reviewMissionSubmission('${item.id}', false)" class="flex-1 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg">Reject</button>
                </div>
            </div>
        `;
    }).join('');
}

async function syncAdminVerificationQueue() {
    if (!isAdminSession()) {
        clearAdminSessionView();
        return;
    }

    const { listEl } = ensureAdminDomElements();
    if (!listEl) return;

    listEl.innerHTML = '<p class="text-xs text-slate-500">Loading pending verifications...</p>';

    const db = getFirestoreDbSafe();
    let firestoreItems = [];

    if (isFirestoreReady() && db) {
        try {
            const snap = await db.collection('missionVerifications').get();
            firestoreItems = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        } catch (err) {
            console.error('Admin queue Firestore load error:', err);
            listEl.innerHTML = `<p class="text-xs text-red-600">Failed to load Firestore queue: ${err.message}</p>`;
            return;
        }
    }

    renderAdminQueueItems(firestoreItems);
}

function subscribeAdminVerificationQueue() {
    if (typeof adminQueueUnsubscribe === 'function') {
        adminQueueUnsubscribe();
        adminQueueUnsubscribe = null;
    }

    const db = getFirestoreDbSafe();
    if (!isFirestoreReady() || !db) return;

    try {
        adminQueueUnsubscribe = db.collection('missionVerifications').onSnapshot(
            (snap) => {
                if (!isAdminSession()) return;
                const firestoreItems = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
                renderAdminQueueItems(firestoreItems);
            },
            (err) => {
                console.warn('Admin queue live listener warning:', err);
            }
        );
    } catch (err) {
        console.warn('Could not attach admin queue listener:', err);
    }
}

async function creditApprovedMissionToUser(item) {
    const xpGain = Number(item.xp ?? item.xpReward ?? 20);
    const targetUid = item.userUid || item.userId || null;
    const targetEmail = (item.userEmail || '').trim().toLowerCase();
    const targetUsername = (item.userName || item.username || item.nickname || '').trim().toLowerCase();
    const db = getFirestoreDbSafe();

    let firestoreUpdated = false;

    if (db) {
        try {
            let userRef = null;

            if (targetUid) {
                userRef = db.collection('users').doc(targetUid);
            } else if (targetEmail) {
                const qSnap = await db.collection('users').where('email', '==', item.userEmail).limit(1).get();
                if (!qSnap.empty) userRef = qSnap.docs[0].ref;
            }

            if (userRef) {
                const snap = await userRef.get();
                const userData = snap.exists ? (snap.data() || {}) : {};
                const currentXp = Number(userData.xp || 0);
                const newXp = currentXp + xpGain;
                const newLevel = typeof calculateLevelFromXp === 'function'
                    ? calculateLevelFromXp(newXp)
                    : Math.floor(newXp / 50) + 1;

                const completed = Array.isArray(userData.completedMissions) ? [...userData.completedMissions] : [];
                const missionId = item.missionId;
                const alreadyCompleted = missionId !== undefined && missionId !== null &&
                    completed.some(m => String(m) === String(missionId));

                if (missionId !== undefined && missionId !== null && !alreadyCompleted) {
                    completed.push(missionId);
                }

                await userRef.set({
                    xp: newXp,
                    level: newLevel,
                    completedMissions: completed
                }, { merge: true });

                firestoreUpdated = true;
                console.log(`Updated Firestore users/${userRef.id}: XP ${currentXp} -> ${newXp}`);
            } else {
                console.warn('No matching Firestore user doc found for item:', item);
            }
        } catch (err) {
            console.error('Firestore XP credit failed:', err);
            showAdminAlert(`Approved submission, but Firestore XP update failed: ${err.message}`, true);
        }
    }

    if (typeof getUsersRegistry === 'function' && typeof saveUsersRegistry === 'function') {
        const registry = getUsersRegistry();
        const matchKey = Object.keys(registry).find((k) => {
            const u = registry[k] || {};
            return (targetUid && u.uid === targetUid) ||
                (targetUsername && (u.username || u.nickname || '').toLowerCase() === targetUsername) ||
                (targetEmail && (u.email || '').toLowerCase() === targetEmail);
        });
        if (matchKey) {
            const u = registry[matchKey];
            const newXp = Number(u.xp || 0) + xpGain;
            u.xp = newXp;
            u.level = typeof calculateLevelFromXp === 'function'
                ? calculateLevelFromXp(newXp)
                : Math.floor(newXp / 50) + 1;
            u.completedMissions = Array.isArray(u.completedMissions) ? u.completedMissions : [];
            const missionId = item.missionId;
            if (missionId !== undefined && missionId !== null && !u.completedMissions.some(m => String(m) === String(missionId))) {
                u.completedMissions.push(missionId);
            }
            saveUsersRegistry(registry);
        }
    }

    if (window.state && window.state.currentUser && targetUid && window.state.currentUser.uid === targetUid) {
        window.state.xp = Number(window.state.xp || 0) + xpGain;
        if (typeof updateDashboardUI === 'function') updateDashboardUI();
        if (typeof renderMissions === 'function') renderMissions();
    }

    return firestoreUpdated;
}

async function handleAdminDecision(verificationId, approved) {
    let targetItem = null;
    const localItems = getLocalVerificationQueue();
    targetItem = localItems.find((i) => i.id === verificationId) || null;

    if (targetItem && targetItem.missionId !== undefined && targetItem.missionId !== null && typeof clearPendingMissionApproval === 'function') {
        clearPendingMissionApproval(targetItem.missionId);
    }

    const db = getFirestoreDbSafe();
    if (isFirestoreReady() && db) {
        try {
            const docRef = db.collection('missionVerifications').doc(verificationId);
            const snap = await docRef.get();
            if (snap.exists) {
                targetItem = { id: snap.id, ...snap.data() };
            }
            await docRef.set({
                status: approved ? 'approved' : 'rejected_by_admin',
                reviewedAt: new Date().toISOString(),
                reviewedBy: ADMIN_CREDENTIALS.username
            }, { merge: true });
        } catch (err) {
            console.warn('Firestore decision update warning:', err);
        }
    }

    const updatedLocal = localItems.map((i) =>
        i.id === verificationId
            ? { ...i, status: approved ? 'approved' : 'rejected_by_admin', reviewedAt: new Date().toISOString() }
            : i
    );
    saveLocalVerificationQueue(updatedLocal);

    const xpGain = Number(targetItem?.xp ?? targetItem?.xpReward ?? 20);
    const who = targetItem?.userName || targetItem?.nickname || targetItem?.username || 'user';

    if (approved && targetItem) {
        await creditApprovedMissionToUser(targetItem);
        showAdminAlert(`Approved "${targetItem.missionTitle}" for ${who} (+${xpGain} XP).`, false);
    } else if (targetItem) {
        showAdminAlert(`Rejected photo submission from ${who} for "${targetItem.missionTitle}".`, true);
    }

    syncAdminVerificationQueue();
}

const reviewMissionSubmission = handleAdminDecision;

document.addEventListener('DOMContentLoaded', () => {
    installAdminNavigationLock();

    if (typeof window.switchTab === 'function' && !window.switchTab._adminWrapped) {
        const origSwitchTab = window.switchTab;
        const wrappedSwitchTab = function (tabName, ...rest) {
            if (isAdminSession()) {
                applyAdminConsoleLayout();
                return;
            }
            clearAdminSessionView();
            return origSwitchTab.apply(this, [tabName, ...rest]);
        };
        wrappedSwitchTab._adminWrapped = true;
        window.switchTab = wrappedSwitchTab;
    }

    if (!isAdminSession()) {
        clearAdminSessionView();
    } else {
        applyAdminConsoleLayout();
    }
});