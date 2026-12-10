const GEMINI_API_KEY = "AQ.Ab8RN6IQzE3s8Z8n2FgxblQ6ViNAUEnReQEo5v85phlE2CyA_g";

const firebaseConfig = {
    apiKey: "AIzaSyAK0dlnT5gorWCS9fwz0U2Tg-foZkvzlag",
    authDomain: "greenjourney-c2013.firebaseapp.com",
    projectId: "greenjourney-c2013",
    storageBucket: "greenjourney-c2013.firebasestorage.app",
    messagingSenderId: "633895943335",
    appId: "1:633895943335:web:e6705ccdbc0febd6d16f82",
    measurementId: "G-Y06R2RDB8R"
};

let firebaseAuth = null;
let firebaseDb = null;
let firebaseAnalytics = null;
const isFirebaseConfigured = Boolean(firebaseConfig.apiKey) && firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY";

if (isFirebaseConfigured && window.firebase) {
    const app = !firebase.apps.length ? firebase.initializeApp(firebaseConfig) : firebase.app();
    firebaseAuth = firebase.auth();
    firebaseDb = firebase.firestore();
    if (typeof firebase.analytics === 'function') {
        try {
            firebaseAnalytics = firebase.analytics(app);
        } catch (analyticsErr) {
            console.warn("Analytics skipped:", analyticsErr);
        }
    }
}

function getLifetimeMissionCount(s) {
    const todayCount = Array.isArray(s?.completedMissions) ? s.completedMissions.length : 0;
    const savedTotal = Number(s?.totalMissionsCompleted ?? s?.currentUser?.totalMissionsCompleted ?? 0);
    // Infer minimum completed missions from XP for accounts that earned XP before totalMissionsCompleted existed
    const inferredFromXp = Math.floor(Number(s?.xp ?? s?.currentUser?.xp ?? 0) / 15);
    return Math.max(todayCount, savedTotal, inferredFromXp);
}

const state = {
    currentUser: null,
    xp: 0,
    level: 1,
    streak: 1,
    completedMissions: [],
    totalMissionsCompleted: 0,
    activeTitle: 'Seedling Starter',
    friends: [], // Array of friend objects: { uid, username, nickname, title, xp, level }
    incomingRequests: [],
    outgoingRequests: [],
    missions: [
        // Solo Missions
        { id: 1, title: 'Recycle Right', category: 'Waste Diversion', xp: 20, mode: 'solo', photoRequired: true, icon: '♻️' },
        { id: 2, title: 'Bring Your Own Bottle', category: 'Plastic Reduction', xp: 15, mode: 'solo', photoRequired: true, icon: '🥤' },
        { id: 3, title: 'Pedal or Walk', category: 'Sustainable Mobility', xp: 25, mode: 'solo', photoRequired: true, icon: '🚴' },
        { id: 4, title: 'Plant & Grow', category: 'Green Spaces', xp: 25, mode: 'solo', photoRequired: true, icon: '🌱' },
        { id: 5, title: 'Ride Public Transit', category: 'Sustainable Mobility', xp: 20, mode: 'solo', photoRequired: true, icon: '🚌' },
        { id: 6, title: 'Save Energy', category: 'Energy Conservation', xp: 15, mode: 'solo', photoRequired: true, icon: '💡' },
        { id: 7, title: 'Reuse & Repair', category: 'Circular Living', xp: 20, mode: 'solo', photoRequired: true, icon: '🧵' },
        // Partner Missions
        { id: 8, title: 'Litter Pick-up', category: 'Campus Clean-up', xp: 30, mode: 'partner', photoRequired: true, icon: '🧹' },
        { id: 9, title: 'Plant-based Meal', category: 'Food Sustainability', xp: 20, mode: 'partner', photoRequired: true, icon: '🥗' },
        { id: 10, title: 'Reusable Bag', category: 'Plastic Reduction', xp: 15, mode: 'partner', photoRequired: true, icon: '🛍️' }
    ],
    characters: [
        { id: 1, name: 'Sproutling', reqLevel: 1, icon: '🌱', desc: 'A tiny shoot eager to grow.' },
        { id: 2, name: 'Tide Turtle', reqLevel: 2, icon: '🐢', desc: 'Glides calmly through clean waters.' },
        { id: 3, name: 'Forest Deer', reqLevel: 3, icon: '🦌', desc: 'Roams peacefully across green trails.' },
        { id: 4, name: 'River Otter', reqLevel: 4, icon: '🦦', desc: 'Plays along healthy, clear streams.' },
        { id: 5, name: 'Canopy Owl', reqLevel: 5, icon: '🦉', desc: 'Watches over lush treetops at dusk.' },
        { id: 6, name: 'Ember Fox', reqLevel: 6, icon: '🦊', desc: 'Quick-witted guardian of woodland paths.' },
        { id: 7, name: 'Bamboo Panda', reqLevel: 8, icon: '🐼', desc: 'Loves bamboo groves and fresh air.' },
        { id: 8, name: 'Verdant Drake', reqLevel: 10, icon: '🐉', desc: 'Mythic spirit of thriving ecosystems.' }
    ],
    titles: [
        { id: 'seedling_starter', name: 'Seedling Starter', reqText: 'Available from Level 1', unlocked: s => s.level >= 1 },
        { id: 'eco_snapper', name: 'Eco Snapper', reqText: 'Complete 1 mission', unlocked: s => getLifetimeMissionCount(s) >= 1 },
        { id: 'green_streak', name: 'Green Streak', reqText: 'Complete 4 missions', unlocked: s => getLifetimeMissionCount(s) >= 4 },
        { id: 'trail_guardian', name: 'Trail Guardian', reqText: 'Reach Level 2 (50 XP)', unlocked: s => s.level >= 2 },
        { id: 'campus_warden', name: 'Campus Warden', reqText: 'Reach Level 3 (100 XP)', unlocked: s => s.level >= 3 },
        { id: 'eco_champion', name: 'Eco Champion', reqText: 'Complete all 10 daily missions', unlocked: s => getLifetimeMissionCount(s) >= 10 }
    ],
    achievements: [
        { id: 'seedling_start', title: 'Journey Begins', icon: '🌱', desc: 'Create your GreenJourney account and start your eco path.', check: () => true },
        { id: 'first_step', title: 'First Eco Snap', icon: '📸', desc: 'Complete 1 AI-verified green mission.', check: s => getLifetimeMissionCount(s) >= 1 },
        { id: 'eco_hat_trick', title: 'Green Streak', icon: '🌿', desc: 'Complete 4 AI-verified missions.', check: s => getLifetimeMissionCount(s) >= 4 },
        { id: 'daily_champion', title: 'Daily Champion', icon: '🏆', desc: 'Complete all 10 daily green missions.', check: s => getLifetimeMissionCount(s) >= 10 },
        { id: 'rising_guardian', title: 'Rising Guardian', icon: '⭐', desc: 'Reach Level 2 (50+ XP).', check: s => s.level >= 2 },
        { id: 'campus_legend', title: 'Campus Eco Legend', icon: '👑', desc: 'Reach Level 3 (100+ XP).', check: s => s.level >= 3 }
    ],
    overallUsers: []
};

function getUsersRegistry() {
    return JSON.parse(localStorage.getItem('gj_users') || '{}');
}

function saveUsersRegistry(users) {
    localStorage.setItem('gj_users', JSON.stringify(users));
}

function getLocalFriendRequests() {
    return JSON.parse(localStorage.getItem('gj_friend_requests') || '[]');
}

function saveLocalFriendRequests(requests) {
    localStorage.setItem('gj_friend_requests', JSON.stringify(requests));
}

async function syncPublicProfileFromState(overrides = {}) {
    if (!isFirebaseConfigured || !firebaseDb) return;
    const cu = state.currentUser || {};
    const uid = overrides.uid || cu.uid;
    if (!uid || String(uid).startsWith('demo_') || String(uid).startsWith('local_')) return;

    const username = overrides.username ?? cu.username ?? '';
    const nickname = overrides.nickname ?? cu.nickname ?? username ?? 'Explorer';
    const xp = Number(overrides.xp ?? state.xp ?? cu.xp ?? 0);
    const level = Number(overrides.level ?? state.level ?? Math.floor(xp / 50) + 1);
    const streak = Number(overrides.streak ?? state.streak ?? cu.streak ?? 1);
    const avatarUrl = overrides.avatarUrl ?? cu.avatarUrl ?? '';
    const activeTitle = overrides.activeTitle ?? state.activeTitle ?? cu.activeTitle ?? 'Seedling Starter';

    try {
        await firebaseDb.collection('publicProfiles').doc(uid).set({
            uid,
            username,
            usernameLower: String(username).trim().replace(/^@+/, '').toLowerCase(),
            nickname,
            avatarUrl,
            activeTitle,
            xp,
            level,
            streak,
            updatedAt: new Date().toISOString()
        }, { merge: true });
    } catch (err) {
        console.warn('Public profile sync error:', err);
    }
}

function saveData() {
    if (!state.currentUser) return;
    const users = getUsersRegistry();
    const email = state.currentUser.email;
    const activeDate = state.currentUser.lastActiveDate || new Date().toISOString().slice(0, 10);
    const lifetimeCount = getLifetimeMissionCount({
        ...state,
        totalMissionsCompleted: Math.max(
            Number(state.totalMissionsCompleted || 0),
            Number(state.currentUser.totalMissionsCompleted || 0),
            (state.completedMissions || []).length
        )
    });

    state.totalMissionsCompleted = lifetimeCount;
    state.currentUser.totalMissionsCompleted = lifetimeCount;

    const existingLocal = { ...(users[email] || {}) };
    delete existingLocal.password;

    users[email] = {
        ...existingLocal,
        ...state.currentUser,
        lastActiveDate: activeDate,
        activeTitle: state.activeTitle,
        friends: state.friends,
        xp: state.xp,
        streak: state.streak,
        completedMissions: state.completedMissions,
        totalMissionsCompleted: lifetimeCount
    };
    delete users[email].password;
    saveUsersRegistry(users);

    if (isFirebaseConfigured && firebaseDb && state.currentUser.uid) {
        firebaseDb.collection('users').doc(state.currentUser.uid).set({
            username: state.currentUser.username || '',
            usernameLower: (state.currentUser.username || '').toLowerCase(),
            nickname: state.currentUser.nickname || state.currentUser.username || '',
            activeTitle: state.activeTitle,
            friends: state.friends,
            avatarUrl: state.currentUser.avatarUrl || '',
            joinedAt: state.currentUser.joinedAt || new Date().toISOString(),
            email: state.currentUser.email,
            xp: state.xp,
            streak: state.streak,
            completedMissions: state.completedMissions,
            totalMissionsCompleted: lifetimeCount,
            lastActiveDate: state.currentUser.lastActiveDate || new Date().toLocaleDateString('en-CA')
        }, { merge: true }).catch(err => console.error("Firestore sync error:", err));

        syncPublicProfileFromState();
    }
}