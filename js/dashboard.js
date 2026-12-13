function normalizeIdValue(val) {
    return val === undefined || val === null ? '' : String(val).trim();
}

function normalizeUsernameValue(val) {
    return val === undefined || val === null ? '' : String(val).trim().replace(/^@+/, '').toLowerCase();
}

function normalizeEmailValue(val) {
    return val === undefined || val === null ? '' : String(val).trim().toLowerCase();
}

function isSameLeaderboardUser(entry = {}, selfMeta = {}) {
    const eUid = normalizeIdValue(entry.uid || entry.id);
    const eUser = normalizeUsernameValue(entry.username);
    const eEmail = normalizeEmailValue(entry.email);

    const sUid = normalizeIdValue(selfMeta.uid);
    const sUser = normalizeUsernameValue(selfMeta.username);
    const sEmail = normalizeEmailValue(selfMeta.email);

    const sameUid = Boolean(sUid && eUid && sUid === eUid);
    const sameUser = Boolean(sUser && eUser && sUser === eUser);
    const sameEmail = Boolean(sEmail && eEmail && sEmail === eEmail);

    return sameUid || sameUser || sameEmail;
}

function isRealAccountEntry(entry = {}) {
    const uid = normalizeIdValue(entry.uid || entry.id);
    if (!uid) return false;
    if (uid.startsWith('demo_') || uid.startsWith('local_')) return false;
    return true;
}

function applyMobileCleanLayoutTweaks() {
    const appView = document.getElementById('app-view');
    if (appView) {
        appView.classList.add('overflow-x-hidden', 'max-w-full');
    }

    const tabBar = document.getElementById('dashboard-tab-bar');
    if (tabBar) {
        tabBar.classList.remove('overflow-x-auto', 'flex-nowrap');
        tabBar.classList.add('grid', 'grid-cols-2', 'sm:flex', 'max-w-full');
        tabBar.querySelectorAll('button').forEach((btn) => {
            btn.classList.remove('shrink-0');
            btn.classList.add('whitespace-nowrap', 'w-full', 'sm:w-auto');
        });
    }
}

function syncHeaderAvatar() {
    const avatarImg = document.getElementById('header-avatar-img');
    const avatarFallback = document.getElementById('header-avatar-fallback');
    const user = (typeof state !== 'undefined' && state && state.currentUser) ||
        (window.state && window.state.currentUser) ||
        {};

    const label = String(user.nickname || user.username || user.email || 'U').trim();
    if (avatarFallback) {
        avatarFallback.textContent = (label[0] || 'U').toUpperCase();
    }

    if (!avatarImg || !avatarFallback) return;

    const photoUrl = String(
        user.avatarUrl ||
        user.avatar ||
        user.photoURL ||
        user.profilePicture ||
        user.pfp ||
        ''
    ).trim();

    avatarImg.onerror = () => {
        avatarImg.removeAttribute('src');
        avatarImg.classList.add('hidden');
        avatarFallback.classList.remove('hidden');
    };

    if (photoUrl) {
        if (avatarImg.getAttribute('src') !== photoUrl) {
            avatarImg.src = photoUrl;
        }
        avatarImg.classList.remove('hidden');
        avatarFallback.classList.add('hidden');
    } else {
        avatarImg.removeAttribute('src');
        avatarImg.classList.add('hidden');
        avatarFallback.classList.remove('hidden');
    }
}

async function syncMyXpToPublicLeaderboard() {
    if (!state.currentUser) return;
    if (typeof isFirebaseConfigured === 'undefined' || !isFirebaseConfigured || !firebaseDb) return;

    const uid = normalizeIdValue(state.currentUser.uid);
    if (!uid || uid.startsWith('demo_') || uid.startsWith('local_')) return;

    const xp = Number(state.xp || 0);
    const level = Number(state.level || Math.floor(xp / 50) + 1);
    const streak = Number(state.streak || 1);
    const emailStr = typeof state.currentUser.email === 'string' ? state.currentUser.email : '';
    const fallbackName = emailStr.includes('@') ? emailStr.split('@')[0] : 'Explorer';
    const nickname = state.currentUser.nickname || state.currentUser.username || fallbackName;
    const username = state.currentUser.username || fallbackName;
    const title = state.activeTitle || state.currentUser.activeTitle || 'Seedling Starter';
    const avatarUrl = String(
        state.currentUser.avatarUrl ||
        state.currentUser.avatar ||
        state.currentUser.photoURL ||
        state.currentUser.profilePicture ||
        state.currentUser.pfp ||
        ''
    ).trim();

    try {
        await firebaseDb.collection('publicProfiles').doc(uid).set({
            uid,
            username,
            usernameLower: normalizeUsernameValue(username),
            nickname,
            avatarUrl,
            activeTitle: title,
            xp,
            level,
            streak,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch (err) {
        console.warn('Could not sync XP to publicProfiles collection:', err);
    }
}

function addDocToLeaderboardMap(usersMap, docId, d = {}) {
    const uid = normalizeIdValue(d.uid || docId);
    if (!uid || uid.startsWith('demo_') || uid.startsWith('local_')) return;

    const username = d.username || 'player';
    const key = uid || normalizeUsernameValue(username);
    if (!key) return;

    const xp = Number(d.xp || 0);
    const existing = usersMap.get(key);
    usersMap.set(key, {
        uid,
        username,
        nickname: d.nickname || existing?.nickname || username || 'Explorer',
        title: d.activeTitle || d.title || existing?.title || 'Seedling Starter',
        xp: Number.isFinite(xp) ? xp : Number(existing?.xp || 0),
        level: Number(d.level || Math.floor((Number.isFinite(xp) ? xp : 0) / 50) + 1)
    });
}

async function refreshOverallUsersFromFirestore() {
    if (typeof isFirebaseConfigured === 'undefined' || !isFirebaseConfigured || !firebaseDb) {
        state.overallUsers = [];
        renderLeaderboard();
        return;
    }

    const usersMap = new Map();

    try {
        const pubSnap = await firebaseDb.collection('publicProfiles').get();
        pubSnap.forEach((doc) => addDocToLeaderboardMap(usersMap, doc.id, doc.data() || {}));
    } catch (err) {
        console.warn('Could not load publicProfiles:', err);
    }

    try {
        const usersSnap = await firebaseDb.collection('users').get();
        usersSnap.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.role || '').toLowerCase() === 'admin') return;
            addDocToLeaderboardMap(usersMap, doc.id, d);
        });
    } catch (_) {
        // Expected when users collection is restricted to owner/admin
    }

    state.overallUsers = [...usersMap.values()]
        .sort((a, b) => Number(b.xp || 0) - Number(a.xp || 0))
        .slice(0, 5);

    renderLeaderboard();
}

function getLocalDateKey(dateObj = new Date()) {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getPreviousDateKey(dateObj = new Date()) {
    const prev = new Date(dateObj);
    prev.setDate(prev.getDate() - 1);
    return getLocalDateKey(prev);
}

function normalizeStoredDateKey(rawDate) {
    if (!rawDate) return '';
    // Handle Firestore Timestamp object ({ toDate() } or { seconds })
    if (typeof rawDate === 'object') {
        if (typeof rawDate.toDate === 'function') {
            return getLocalDateKey(rawDate.toDate());
        }
        if (typeof rawDate.seconds === 'number') {
            return getLocalDateKey(new Date(rawDate.seconds * 1000));
        }
        return '';
    }
    const str = String(rawDate).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? '' : getLocalDateKey(parsed);
}

function parseDateKeyToDayNumber(dateKey) {
    const cleanKey = normalizeStoredDateKey(dateKey);
    if (!cleanKey) return null;
    const [year, month, day] = cleanKey.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day) / 86400000);
}

function applyDailyStreakAndMissionReset(account) {
    const todayKey = getLocalDateKey();
    const todayDayNum = parseDateKeyToDayNumber(todayKey);

    // Fallback to joinedAt if lastActiveDate was never saved on an older account
    const rawLastActive = account.lastActiveDate || state.currentUser?.lastActiveDate || account.joinedAt || '';
    const lastDayNum = parseDateKeyToDayNumber(rawLastActive);

    let nextStreak = Number(account.streak ?? state.streak ?? 1);
    let missionsReset = false;

    if (lastDayNum === null) {
        // No valid date anywhere: reset streak to 1
        nextStreak = 1;
        account.lastActiveDate = todayKey;
    } else if (lastDayNum === todayDayNum) {
        // Already logged in today: keep current streak (minimum 1)
        nextStreak = Math.max(1, nextStreak);
        account.lastActiveDate = todayKey;
    } else if (todayDayNum - lastDayNum === 1) {
        // Logged in consecutive day (0 skipped days): increment streak & reset daily missions
        nextStreak = Math.max(1, nextStreak) + 1;
        account.lastActiveDate = todayKey;
        account.completedMissions = [];
        missionsReset = true;
    } else {
        // Skipped 1 or more days without logging in: burn streak back to 1 & reset daily missions
        nextStreak = 1;
        account.lastActiveDate = todayKey;
        account.completedMissions = [];
        missionsReset = true;
    }

    state.streak = nextStreak;
    account.streak = nextStreak;

    if (missionsReset) {
        state.completedMissions = [];
        if (typeof applyPendingMissionIds === 'function') {
            applyPendingMissionIds([], false);
        } else {
            state.pendingMissions = [];
        }
    }
}

function enterDashboard(account) {
    if (!account.joinedAt) account.joinedAt = new Date().toISOString();
    state.currentUser = account;
    state.xp = Number(account.xp || 0);
    state.streak = Number(account.streak || 1);
    state.completedMissions = Array.isArray(account.completedMissions) ? account.completedMissions : [];
    state.activeTitle = account.activeTitle || 'Seedling Starter';
    state.friends = Array.isArray(account.friends) ? account.friends : [];

    applyDailyStreakAndMissionReset(account);
    saveData();

    document.getElementById('starter-view').classList.add('hidden');
    const appView = document.getElementById('app-view');
    appView.classList.remove('hidden');
    appView.classList.add('flex');

    calculateLevel();
    syncHeaderAvatar();
    applyMobileCleanLayoutTweaks();
    renderMissions();
    renderCharacters();
    renderLeaderboard();
    renderFriendsSection();
    renderProfile();
    syncMyXpToPublicLeaderboard();
    refreshOverallUsersFromFirestore();
    syncFriendsAndRequests();
    switchTab('missions');
}

const partnerDualFilesMap = new Map();

function getPartnerProofInstructions(mission, mode = '1_photo') {
    const titleLower = String(mission?.title || '').trim().toLowerCase();

    let actionExample = `performing "${mission?.title || 'this mission'}" with the item/activity clearly visible`;
    if (titleLower.includes('litter')) {
        actionExample = 'holding collected litter or trash bags in your hands while taking the selfie';
    } else if (titleLower.includes('meal') || titleLower.includes('plant-based')) {
        actionExample = 'with your plant-based meal clearly visible alongside you in the selfie';
    } else if (titleLower.includes('bag') || titleLower.includes('reusable')) {
        actionExample = 'holding or carrying your reusable tote/shopping bag clearly in the selfie';
    }

    if (mode === '2_photos') {
        return `Upload <strong>2 separate selfies</strong>: <strong>Photo 1</strong> = your selfie ${actionExample}; <strong>Photo 2</strong> = your partner's selfie ${actionExample}. Real camera photos only (no screenshots or Google images).`;
    }

    return `Upload <strong>1 shared selfie</strong> showing <strong>both of your faces</strong> together ${actionExample}. Real camera photo only (no screenshots or Google images).`;
}

function syncPartnerCardSize(missionId, mode = '1_photo') {
    const listEl = document.getElementById('partner-mission-list');
    if (listEl) {
        listEl.classList.add('items-start');
        listEl.style.alignItems = 'start';
    }

    const card = document.querySelector(`[data-mission-id="${missionId}"]`);
    if (!card) return;

    const isDual = mode === '2_photos';
    card.classList.toggle('self-start', isDual);
    card.classList.toggle('partner-dual-active', isDual);
    card.style.alignSelf = isDual ? 'start' : '';
}

function updatePartnerMissionProofUI(missionId) {
    const mission = Array.isArray(state.missions)
        ? state.missions.find(m => String(m.id) === String(missionId))
        : null;
    const modeSelect = document.getElementById(`partner-proof-mode-${missionId}`);
    const guideEl = document.getElementById(`partner-proof-guide-${missionId}`);
    const singleBox = document.getElementById(`partner-single-upload-${missionId}`);
    const dualBox = document.getElementById(`partner-dual-upload-${missionId}`);

    if (!modeSelect) return;
    const mode = modeSelect.value === '2_photos' ? '2_photos' : '1_photo';

    if (guideEl && mission) {
        guideEl.innerHTML = getPartnerProofInstructions(mission, mode);
    }
    if (singleBox) {
        singleBox.classList.toggle('hidden', mode !== '1_photo');
    }
    if (dualBox) {
        dualBox.classList.toggle('hidden', mode !== '2_photos');
    }

    syncPartnerCardSize(missionId, mode);
}

function updatePartnerDualButtonLabel(missionId, slotNum, inputEl) {
    const file = inputEl?.files?.[0] || null;
    const key = `${missionId}-${slotNum}`;
    if (file) {
        partnerDualFilesMap.set(key, file);
    } else {
        partnerDualFilesMap.delete(key);
    }

    const textSpan = document.getElementById(`partner-file-label-${slotNum}-${missionId}`);
    const iconEl = document.getElementById(`partner-file-icon-${slotNum}-${missionId}`);
    const baseText = slotNum === 1 ? '1. Your Selfie with Mission' : "2. Partner's Selfie with Mission";

    if (textSpan) {
        textSpan.textContent = file ? `${baseText} (${file.name.slice(0, 22)})` : baseText;
    }
    if (iconEl) {
        iconEl.className = file ? 'fa-solid fa-check mr-1.5' : 'fa-solid fa-camera mr-1.5';
    }
}

function submitDualPartnerPhotos(missionId) {
    const input1 = document.getElementById(`partner-file-1-${missionId}`);
    const input2 = document.getElementById(`partner-file-2-${missionId}`);
    const f1 = input1?.files?.[0] || partnerDualFilesMap.get(`${missionId}-1`) || null;
    const f2 = input2?.files?.[0] || partnerDualFilesMap.get(`${missionId}-2`) || null;

    if (!f1 || !f2) {
        alert("Please select both Photo 1 (your selfie) and Photo 2 (your partner's selfie) before submitting.");
        return;
    }

    if (typeof handlePartnerPhotoMission === 'function') {
        handlePartnerPhotoMission(missionId, '2_photos', f1, f2, input1, input2);
    }
}

function createMissionCard(mission) {
    if (typeof startPendingMissionsListener === 'function') {
        startPendingMissionsListener();
    }

    const completedList = Array.isArray(state.completedMissions) ? state.completedMissions : [];
    const friendsList = Array.isArray(state.friends) ? state.friends : [];
    const normId = (val) => (typeof normalizeMissionId === 'function' ? normalizeMissionId(val) : String(val));
    const isPendingCheck = (val) => (typeof isMissionPendingApproval === 'function' ? isMissionPendingApproval(val) : false);

    const isDone = completedList.some(id => normId(id) === normId(mission.id));
    const isPending = !isDone && isPendingCheck(mission.id);
    const isPartner = mission.mode === 'partner';
    const hasFriends = friendsList.length > 0;
    const isPartnerLocked = isPartner && !hasFriends;

    const card = document.createElement('div');
    card.dataset.missionId = String(mission.id);
    card.className = `p-4 rounded-xl border ${
        isPartnerLocked
            ? 'border-slate-200 bg-slate-50/80 opacity-80'
            : isDone
                ? 'border-emerald-200 bg-emerald-50/30'
                : isPending
                    ? 'border-amber-200 bg-amber-50/30'
                    : 'border-slate-200 bg-white'
    } shadow-sm flex flex-col justify-between space-y-3`;

    const friendOptions = friendsList
        .map(f => `<option value="${f.nickname}">${f.nickname} (${f.username})</option>`)
        .join('');

    const partnerControlsHtml = isPartner && !isDone && !isPending && hasFriends
        ? `<div class="pt-2 space-y-2 border-t border-slate-100">
             <div>
               <label class="block text-[11px] font-semibold text-slate-500 mb-1">Choose Friend Partner</label>
               <select id="partner-select-${mission.id}" class="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500">
                 ${friendOptions}
               </select>
             </div>
             <div>
               <label class="block text-[11px] font-semibold text-slate-500 mb-1">Proof Photo Option</label>
               <select id="partner-proof-mode-${mission.id}" onchange="updatePartnerMissionProofUI(${mission.id})"
                 class="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500">
                 <option value="1_photo">1 Shared Selfie (Both Faces + Action)</option>
                 <option value="2_photos">2 Separate Selfies (You + Partner)</option>
               </select>
             </div>
             <div id="partner-proof-guide-${mission.id}" class="text-[11px] text-indigo-900 bg-indigo-50/80 border border-indigo-100 rounded-lg p-2 leading-relaxed">
               ${getPartnerProofInstructions(mission, '1_photo')}
             </div>
           </div>`
        : '';

    let actionHtml = '';
    if (isPartnerLocked) {
        actionHtml = `
            <button type="button" onclick="switchTab('friends')"
                class="w-full py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg text-xs transition-colors">
                <i class="fa-solid fa-lock mr-1.5"></i> Add a Friend to Unlock
            </button>
        `;
    } else if (isDone) {
        actionHtml = `
            <button type="button" disabled aria-disabled="true"
                class="w-full py-2 bg-slate-100 text-slate-500 font-semibold rounded-lg text-xs cursor-not-allowed pointer-events-none select-none">
                <i class="fa-solid fa-circle-check text-emerald-500 mr-1.5"></i> Completed &amp; AI Verified
            </button>
        `;
    } else if (isPending) {
        actionHtml = `
            <button type="button" disabled aria-disabled="true"
                class="w-full py-2 bg-slate-100 text-amber-700 font-semibold rounded-lg text-xs cursor-not-allowed pointer-events-none select-none">
                <i class="fa-solid fa-clock text-amber-600 mr-1.5"></i> Pending Admin Review
            </button>
        `;
    } else if (isPartner) {
        actionHtml = `
            <div class="space-y-2">
              <div id="partner-single-upload-${mission.id}">
                <label class="block w-full text-center py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors">
                  <i class="fa-solid fa-camera mr-1.5"></i> Upload 1 Shared Selfie for AI Scan
                  <input type="file" accept="image/*" class="hidden"
                    onchange="handlePartnerPhotoMission(${mission.id}, '1_photo', this.files?.[0] || null, null, this)">
                </label>
              </div>

              <div id="partner-dual-upload-${mission.id}" class="hidden space-y-1.5">
                <label class="block w-full text-center py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors">
                  <i id="partner-file-icon-1-${mission.id}" class="fa-solid fa-camera mr-1.5"></i>
                  <span id="partner-file-label-1-${mission.id}">1. Your Selfie with Mission</span>
                  <input id="partner-file-1-${mission.id}" type="file" accept="image/*" class="hidden"
                    onchange="updatePartnerDualButtonLabel(${mission.id}, 1, this)">
                </label>

                <label class="block w-full text-center py-2 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors">
                  <i id="partner-file-icon-2-${mission.id}" class="fa-solid fa-camera mr-1.5"></i>
                  <span id="partner-file-label-2-${mission.id}">2. Partner's Selfie with Mission</span>
                  <input id="partner-file-2-${mission.id}" type="file" accept="image/*" class="hidden"
                    onchange="updatePartnerDualButtonLabel(${mission.id}, 2, this)">
                </label>

                <button id="partner-dual-submit-${mission.id}" type="button"
                  onclick="event.preventDefault(); event.stopPropagation(); submitDualPartnerPhotos(${mission.id});"
                  class="relative z-10 w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors">
                  <i class="fa-solid fa-wand-magic-sparkles mr-1.5"></i> Submit Both Selfies for AI Scan
                </button>
              </div>
            </div>
        `;
    } else {
        actionHtml = `
            <label class="block w-full text-center py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-xs cursor-pointer transition-colors">
                <i class="fa-solid fa-camera mr-1.5"></i> Submit Photo for AI Scan
                <input type="file" accept="image/*" class="hidden" onchange="handlePhotoMission(${mission.id}, this)">
            </label>
        `;
    }

    const descriptionHtml = isPartner
        ? ''
        : `<p class="text-xs text-slate-600 mt-2 leading-relaxed">${getMissionDescription(mission)}</p>`;

    card.innerHTML = `
        <div class="flex items-start space-x-3">
            <div class="text-3xl bg-slate-100 p-2 rounded-lg">${mission.icon}</div>
            <div class="flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="text-[10px] uppercase font-bold ${isPartner ? 'text-indigo-700 bg-indigo-100' : 'text-emerald-700 bg-emerald-100'} px-2 py-0.5 rounded-full">
                        ${isPartner ? 'Partner' : 'Solo'}
                    </span>
                    <span class="text-[10px] uppercase font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">${mission.category}</span>
                </div>
                <h3 class="font-bold text-slate-800 text-sm mt-1">${mission.title}</h3>
                <p class="text-xs text-slate-500 font-semibold mt-0.5">+${mission.xp} XP Points • <span class="text-emerald-700">Photo Required</span></p>
                ${descriptionHtml}
                ${partnerControlsHtml}
            </div>
        </div>
        <div>${actionHtml}</div>
    `;
    return card;
}

function renderMissions() {
    const soloContainer = document.getElementById('solo-mission-list');
    const partnerContainer = document.getElementById('partner-mission-list');
    const lockBanner = document.getElementById('partner-missions-lock-banner');

    if (!soloContainer || !partnerContainer) return;

    const hasFriends = state.friends.length > 0;
    if (lockBanner) {
        lockBanner.classList.toggle('hidden', hasFriends);
    }

    soloContainer.innerHTML = '';
    partnerContainer.classList.add('items-start');
    partnerContainer.style.alignItems = 'start';
    partnerContainer.innerHTML = '';

    state.missions.forEach(mission => {
        const card = createMissionCard(mission);
        if (mission.mode === 'partner') {
            partnerContainer.appendChild(card);
        } else {
            soloContainer.appendChild(card);
        }
    });

    if (typeof lockAllPendingMissionCardsInDom === 'function') {
        lockAllPendingMissionCardsInDom();
    }
}

function renderCharacters() {
    const container = document.getElementById('character-grid');
    container.innerHTML = '';

    state.characters.forEach(char => {
        const isUnlocked = state.level >= char.reqLevel;
        const card = document.createElement('div');
        card.className = `character-card bg-white p-4 rounded-xl border ${isUnlocked ? 'border-amber-200' : 'border-slate-200 opacity-60'} text-center shadow-sm flex flex-col items-center justify-between space-y-2`;

        card.innerHTML = `
            <div class="text-4xl my-2 ${isUnlocked ? '' : 'filter grayscale'}">${char.icon}</div>
            <div>
                <h4 class="font-bold text-sm text-slate-800">${char.name}</h4>
                <p class="text-[11px] text-slate-500 mt-1">${char.desc}</p>
            </div>
            <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full ${isUnlocked ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}">
                ${isUnlocked ? 'Unlocked' : `Requires Lvl ${char.reqLevel}`}
            </span>
        `;
        container.appendChild(card);
    });
}

function renderLeaderboardRows(tbodyId, entries, emptyMessage = 'No registered users yet.', limit = 5) {
    const container = document.getElementById(tbodyId);
    if (!container) return;
    container.innerHTML = '';

    const safeEntries = Array.isArray(entries) ? entries.filter(Boolean) : [];
    const colSpan = container.closest('table')?.querySelectorAll('thead th').length || 4;

    if (!safeEntries.length) {
        container.innerHTML = `
            <tr>
                <td colspan="${colSpan}" class="py-6 px-4 text-center text-xs text-slate-500">${emptyMessage}</td>
            </tr>
        `;
        return;
    }

    const topFive = [...safeEntries]
        .sort((a, b) => Number(b.xp || 0) - Number(a.xp || 0))
        .slice(0, limit);

    topFive.forEach((user, index) => {
        const row = document.createElement('tr');
        row.className = user.isSelf ? 'bg-emerald-50/70' : 'hover:bg-slate-50';

        const safeNickname = user.nickname || user.username || 'Player';
        const safeTitle = user.title || user.activeTitle || 'Seedling Starter';
        const safeXp = Number(user.xp || 0);
        const safeLevel = typeof computeLevelFromTotalXp === 'function'
            ? computeLevelFromTotalXp(safeXp).level
            : Number(user.level || 1);

        row.innerHTML = `
            <td class="py-2.5 sm:py-3 px-2.5 sm:px-4 text-xs font-semibold whitespace-nowrap">
                ${index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`}
            </td>
            <td class="py-2.5 sm:py-3 px-2.5 sm:px-4 text-slate-800">
                <strong class="font-bold text-xs sm:text-sm break-words">${safeNickname}</strong>
                <span class="block sm:inline-block w-fit mt-1 sm:mt-0 sm:ml-1.5 text-[10px] sm:text-[11px] font-medium text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-full whitespace-nowrap">${safeTitle}</span>
            </td>
            <td class="py-2.5 sm:py-3 px-2 sm:px-4 text-slate-500 text-xs whitespace-nowrap">Lvl ${safeLevel}</td>
            <td class="py-2.5 sm:py-3 px-2.5 sm:px-4 text-right text-xs sm:text-sm font-bold text-emerald-600 whitespace-nowrap">${safeXp} XP</td>
        `;
        container.appendChild(row);
    });
}

function getSelfLeaderboardEntry() {
    const cu = state.currentUser || {};
    const emailStr = typeof cu.email === 'string' ? cu.email : '';
    const fallbackName = emailStr.includes('@') ? emailStr.split('@')[0] : 'Explorer';
    const nickname = cu.nickname || cu.username || fallbackName || 'Explorer';
    const liveXp = Number(state.xp ?? cu.xp ?? 0);
    const liveLevel = Number(state.level ?? Math.floor(liveXp / 50) + 1);

    return {
        uid: cu.uid || 'self',
        username: cu.username || '',
        email: emailStr,
        nickname,
        title: state.activeTitle || cu.activeTitle || 'Seedling Starter',
        xp: liveXp,
        level: liveLevel,
        isSelf: true
    };
}

function renderLeaderboard() {
    const selfEntry = getSelfLeaderboardEntry();
    const selfMeta = {
        uid: state.currentUser?.uid || selfEntry.uid,
        username: state.currentUser?.username || selfEntry.username,
        email: state.currentUser?.email || selfEntry.email
    };

    const overallList = Array.isArray(state.overallUsers) ? state.overallUsers : [];
    const registeredMap = new Map();

    overallList
        .filter(u => u && isRealAccountEntry(u))
        .forEach((u) => {
            const isSelf = isSameLeaderboardUser(u, selfMeta);
            const merged = isSelf
                ? { ...u, ...selfEntry, isSelf: true }
                : { ...u, isSelf: false };
            const key = normalizeIdValue(merged.uid) || normalizeUsernameValue(merged.username);
            if (key) {
                registeredMap.set(key, merged);
            }
        });

    if (state.currentUser && isRealAccountEntry(selfEntry)) {
        const selfKey = normalizeIdValue(selfEntry.uid) || normalizeUsernameValue(selfEntry.username);
        if (selfKey) {
            registeredMap.set(selfKey, {
                ...(registeredMap.get(selfKey) || {}),
                ...selfEntry,
                isSelf: true
            });
        }
    }

    const overallEntries = [...registeredMap.values()]
        .sort((a, b) => Number(b.xp || 0) - Number(a.xp || 0))
        .slice(0, 5);
    renderLeaderboardRows('overall-leaderboard-body', overallEntries, 'No registered users yet.', 5);

    const friendsList = Array.isArray(state.friends) ? state.friends : [];
    const realFriends = friendsList.filter(
        f => f && isRealAccountEntry(f) && !isSameLeaderboardUser(f, selfMeta)
    );
    if (!realFriends.length) {
        renderLeaderboardRows(
            'friends-leaderboard-body',
            [],
            'No friends added yet. Go to the Friends tab to send a request and compete with friends.',
            5
        );
        return;
    }

    const friendsOnlyEntries = [
        selfEntry,
        ...realFriends.map(f => ({ ...f, isSelf: false }))
    ]
        .sort((a, b) => Number(b.xp || 0) - Number(a.xp || 0))
        .slice(0, 5);
    renderLeaderboardRows('friends-leaderboard-body', friendsOnlyEntries, 'No registered users yet.', 5);
}

function switchTab(tabName) {
    const tabBar = document.getElementById('dashboard-tab-bar');
    const isProfile = tabName === 'profile';

    if (tabBar) {
        tabBar.classList.toggle('hidden', isProfile);
    }

    ['missions', 'collection', 'friends', 'leaderboard', 'profile'].forEach(tab => {
        const sec = document.getElementById(`content-${tab}`);
        if (sec) sec.classList.add('hidden');

        const btn = document.getElementById(`tab-${tab}`);
        if (btn) {
            btn.className = "px-4 py-2 border-b-2 border-transparent text-slate-500 font-semibold text-sm hover:text-slate-700 whitespace-nowrap";
        }
    });

    const activeSec = document.getElementById(`content-${tabName}`);
    if (activeSec) activeSec.classList.remove('hidden');

    const activeBtn = document.getElementById(`tab-${tabName}`);
    if (activeBtn) {
        activeBtn.className = "px-4 py-2 border-b-2 border-emerald-600 text-emerald-600 font-semibold text-sm whitespace-nowrap";
    }

    syncHeaderAvatar();
    applyMobileCleanLayoutTweaks();

    if (tabName === 'friends') {
        hideFriendsAlert();
        syncFriendsAndRequests();
    } else if (tabName === 'leaderboard') {
        syncMyXpToPublicLeaderboard();
        refreshOverallUsersFromFirestore();
        renderLeaderboard();
    } else if (isProfile) {
        hideProfileAlert();
        renderProfile();
    }
}