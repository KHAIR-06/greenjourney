const COMMON_DOMAIN_TYPOS = {
    'gmail.con': 'gmail.com',
    'gmial.com': 'gmail.com',
    'gmai.com': 'gmail.com',
    'yahoo.con': 'yahoo.com',
    'hotmail.con': 'hotmail.com',
    'outlok.com': 'outlook.com'
};

const BLOCKED_DUMMY_DOMAINS = [
    'example.com',
    'test.com',
    'fake.com',
    'mailinator.com',
    'tempmail.com',
    '10minutemail.com',
    'guerrillamail.com'
];

let usernameCheckTimer = null;
let usernameCheckSeq = 0;
let liveUsernameState = { status: 'idle', key: '' };

function normalizeUsername(raw) {
    return raw.trim().replace(/^@+/, '').toLowerCase();
}

function validateUsernameFormat(rawUsername) {
    const trimmed = rawUsername.trim();
    const key = normalizeUsername(trimmed);
    if (!/^[a-z0-9_]{3,20}$/.test(key)) {
        return { ok: false, message: 'Username must be 3–20 characters using only letters, numbers, or underscores.' };
    }
    return { ok: true, username: trimmed, key };
}

function validateEmailInput(email) {
    const cleaned = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned)) {
        return { ok: false, message: 'Please enter a valid email address format.' };
    }
    const domain = cleaned.split('@')[1];
    if (COMMON_DOMAIN_TYPOS[domain]) {
        return { ok: false, message: `Did you mean ${cleaned.split('@')[0]}@${COMMON_DOMAIN_TYPOS[domain]}?` };
    }
    if (BLOCKED_DUMMY_DOMAINS.includes(domain)) {
        return { ok: false, message: 'Please use a real personal or university email address.' };
    }
    return { ok: true, email: cleaned };
}

function validateStrongPassword(password) {
    if (password.length < 8) return { ok: false, message: 'Password must be at least 8 characters long.' };
    if (!/[A-Z]/.test(password)) return { ok: false, message: 'Password must include at least one uppercase letter (A–Z).' };
    if (!/[a-z]/.test(password)) return { ok: false, message: 'Password must include at least one lowercase letter (a–z).' };
    if (!/[0-9]/.test(password)) return { ok: false, message: 'Password must include at least one number (0–9).' };
    return { ok: true };
}

async function checkUsernameAvailability(usernameKey) {
    if (isFirebaseConfigured && firebaseDb) {
        const usernameDoc = await firebaseDb.collection('usernames').doc(usernameKey).get();
        if (usernameDoc.exists) return { available: false, source: 'firebase' };
    }
    const users = getUsersRegistry();
    const takenLocally = Object.values(users).some(u => normalizeUsername(u.username || '') === usernameKey);
    return { available: !takenLocally, source: isFirebaseConfigured ? 'firebase' : 'local' };
}

function setUsernameLiveStatus(text, tone = 'neutral') {
    const el = document.getElementById('username-live-status');
    el.textContent = text;
    el.classList.remove('text-slate-400', 'text-red-600', 'text-emerald-600', 'font-semibold');
    if (tone === 'taken') el.classList.add('text-red-600', 'font-semibold');
    else if (tone === 'available') el.classList.add('text-emerald-600', 'font-semibold');
    else el.classList.add('text-slate-400');
}

function handleLiveUsernameInput(rawValue) {
    clearTimeout(usernameCheckTimer);
    const trimmed = rawValue.trim();

    if (!trimmed) {
        liveUsernameState = { status: 'idle', key: '' };
        setUsernameLiveStatus('3–20 letters, numbers, or underscores.', 'neutral');
        return;
    }

    const fmt = validateUsernameFormat(trimmed);
    if (!fmt.ok) {
        liveUsernameState = { status: 'invalid', key: fmt.key };
        setUsernameLiveStatus(fmt.message, 'taken');
        return;
    }

    const seq = ++usernameCheckSeq;
    const targetKey = fmt.key;
    liveUsernameState = { status: 'checking', key: targetKey };
    setUsernameLiveStatus('Checking username availability in Firebase...', 'neutral');

    usernameCheckTimer = setTimeout(async () => {
        try {
            const result = await checkUsernameAvailability(targetKey);
            if (seq !== usernameCheckSeq) return;
            if (!result.available) {
                liveUsernameState = { status: 'taken', key: targetKey };
                setUsernameLiveStatus('Username has been taken. Please choose another.', 'taken');
            } else {
                liveUsernameState = { status: 'available', key: targetKey };
                setUsernameLiveStatus('Username is available!', 'available');
            }
        } catch (err) {
            if (seq !== usernameCheckSeq) return;
            console.warn("Live username check error:", err);
            liveUsernameState = { status: 'idle', key: targetKey };
            setUsernameLiveStatus('Could not verify live availability right now; will check on submit.', 'neutral');
        }
    }, 250);
}

// ==========================================
// LEGAL MODAL & REGISTRATION CONSENT HELPERS
// ==========================================

let activeLegalSection = 'tnc';

const LEGAL_SECTIONS = {
    tnc: {
        title: 'Terms & Conditions',
        checkboxId: 'consent-tnc',
        html: `
            <p><strong>1. Acceptance of Terms:</strong> By creating a GreenJourney account, you agree to use the platform respectfully for campus sustainability missions, friend interactions, and leaderboards.</p>
            <p><strong>2. Mission Proof &amp; Fair Play:</strong> Photo submissions are scanned with AI and reviewed by administrators. Submitting fake, reused, or unrelated photos may result in rejection or account review.</p>
            <p><strong>3. Account Responsibility:</strong> You are responsible for keeping your password secure and ensuring your profile information is accurate.</p>
        `
    },
    privacy: {
        title: 'Privacy Policy',
        checkboxId: 'consent-privacy',
        html: `
            <p><strong>1. Information Collected:</strong> We store your username, nickname, email, progression stats (XP, level, streak, companions), friend connections, and submitted mission photos.</p>
            <p><strong>2. How Data Is Used:</strong> Your data powers mission verification, friend requests, and community leaderboards. Optional email updates are only sent if you opt in.</p>
            <p><strong>3. Storage &amp; Security:</strong> Account and verification records are managed through Firebase services and local browser storage where configured.</p>
        `
    }
};

function switchLegalSection(sectionKey) {
    activeLegalSection = LEGAL_SECTIONS[sectionKey] ? sectionKey : 'tnc';
    const sec = LEGAL_SECTIONS[activeLegalSection];

    const titleEl = document.getElementById('legal-modal-title');
    const bodyEl = document.getElementById('legal-modal-body');
    const tncTab = document.getElementById('legal-tab-tnc');
    const privTab = document.getElementById('legal-tab-privacy');

    if (titleEl) titleEl.textContent = sec.title;
    if (bodyEl) bodyEl.innerHTML = sec.html;

    if (tncTab && privTab) {
        const isTnc = activeLegalSection === 'tnc';
        tncTab.className = isTnc
            ? 'px-3 py-2 border-b-2 border-emerald-600 text-emerald-700'
            : 'px-3 py-2 border-b-2 border-transparent text-slate-500 hover:text-slate-700';
        privTab.className = !isTnc
            ? 'px-3 py-2 border-b-2 border-emerald-600 text-emerald-700'
            : 'px-3 py-2 border-b-2 border-transparent text-slate-500 hover:text-slate-700';
    }
}

function openLegalModal(sectionKey = 'tnc') {
    const modal = document.getElementById('legal-modal');
    if (!modal) return;
    switchLegalSection(sectionKey);
    modal.classList.remove('hidden');
}

function closeLegalModal() {
    const modal = document.getElementById('legal-modal');
    if (modal) modal.classList.add('hidden');
}

function acceptCurrentLegalAndClose() {
    const sec = LEGAL_SECTIONS[activeLegalSection];
    if (sec && sec.checkboxId) {
        const cb = document.getElementById(sec.checkboxId);
        if (cb) cb.checked = true;
    }
    closeLegalModal();
}

function validateRegistrationConsents() {
    const accurateChecked = Boolean(document.getElementById('consent-info-accurate')?.checked);
    const tncChecked = Boolean(document.getElementById('consent-tnc')?.checked);
    const privacyChecked = Boolean(document.getElementById('consent-privacy')?.checked);
    const emailUpdatesChecked = Boolean(document.getElementById('consent-email-updates')?.checked);

    if (!accurateChecked) {
        return { valid: false, message: 'Please confirm that your registration information is accurate.' };
    }
    if (!tncChecked) {
        return { valid: false, message: 'Please agree to the Terms & Conditions before creating an account.' };
    }
    if (!privacyChecked) {
        return { valid: false, message: 'Please acknowledge the Privacy Policy before creating an account.' };
    }

    return {
        valid: true,
        consents: {
            infoAccurateConsent: true,
            termsAccepted: true,
            privacyAccepted: true,
            emailUpdatesConsent: emailUpdatesChecked,
            consentTimestamp: new Date().toISOString()
        }
    };
}