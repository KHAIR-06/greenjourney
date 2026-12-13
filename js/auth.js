let pendingUnverifiedUser = null;

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const LOGIN_ATTEMPTS_STORAGE_KEY = 'gj_login_attempts_v1';

function getLoginAttemptsMap() {
    try {
        const raw = localStorage.getItem(LOGIN_ATTEMPTS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
        return {};
    }
}

function saveLoginAttemptsMap(map) {
    try {
        localStorage.setItem(LOGIN_ATTEMPTS_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {}
}

function normalizeAttemptKey(identifier = '', email = '') {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (cleanEmail) return `email:${cleanEmail}`;
    return `id:${String(identifier || '').trim().toLowerCase()}`;
}

function getLockoutStatus(attemptKey) {
    if (!attemptKey) return { locked: false, remainingMs: 0, count: 0 };
    const map = getLoginAttemptsMap();
    const entry = map[attemptKey];
    if (!entry) return { locked: false, remainingMs: 0, count: 0 };

    const now = Date.now();
    if (entry.lockUntil && now < entry.lockUntil) {
        return {
            locked: true,
            remainingMs: entry.lockUntil - now,
            count: entry.count || MAX_LOGIN_ATTEMPTS
        };
    }

    if (entry.lockUntil && now >= entry.lockUntil) {
        delete map[attemptKey];
        saveLoginAttemptsMap(map);
        return { locked: false, remainingMs: 0, count: 0 };
    }

    return { locked: false, remainingMs: 0, count: entry.count || 0 };
}

function recordFailedLoginAttempt(attemptKey) {
    if (!attemptKey) return { count: 0, attemptsLeft: MAX_LOGIN_ATTEMPTS, locked: false, remainingMs: 0 };
    const map = getLoginAttemptsMap();
    const currentStatus = getLockoutStatus(attemptKey);
    const nextCount = (currentStatus.count || 0) + 1;

    if (nextCount >= MAX_LOGIN_ATTEMPTS) {
        const lockUntil = Date.now() + LOGIN_LOCKOUT_DURATION_MS;
        map[attemptKey] = { count: nextCount, lockUntil };
        saveLoginAttemptsMap(map);
        return {
            count: nextCount,
            attemptsLeft: 0,
            locked: true,
            remainingMs: LOGIN_LOCKOUT_DURATION_MS
        };
    }

    map[attemptKey] = { count: nextCount, lockUntil: null };
    saveLoginAttemptsMap(map);
    return {
        count: nextCount,
        attemptsLeft: MAX_LOGIN_ATTEMPTS - nextCount,
        locked: false,
        remainingMs: 0
    };
}

function clearLoginAttempts(attemptKey) {
    if (!attemptKey) return;
    const map = getLoginAttemptsMap();
    if (map[attemptKey]) {
        delete map[attemptKey];
        saveLoginAttemptsMap(map);
    }
}

function formatRemainingTime(ms) {
    const totalSec = Math.max(1, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins > 0) {
        return `${mins}m ${secs}s`;
    }
    return `${secs}s`;
}

function isWrongPasswordError(err) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    return (
        code.includes('wrong-password') ||
        code.includes('invalid-credential') ||
        code.includes('invalid-login-credentials') ||
        msg.includes('wrong-password') ||
        msg.includes('invalid-credential') ||
        msg.includes('supplied auth credential')
    );
}

function togglePasswordVisibility(inputId, btnEl) {
    const input = document.getElementById(inputId);
    if (!input) return;

    const showPlainText = input.type === 'password';
    input.type = showPlainText ? 'text' : 'password';

    const icon = btnEl?.querySelector('i');
    if (icon) {
        icon.classList.toggle('fa-eye', !showPlainText);
        icon.classList.toggle('fa-eye-slash', showPlainText);
    }
    if (btnEl) {
        btnEl.setAttribute('aria-label', showPlainText ? 'Hide password' : 'Show password');
        btnEl.setAttribute('title', showPlainText ? 'Hide password' : 'Show password');
    }
}

function resetAllPasswordVisibility() {
    const passwordIds = [
        'login-password',
        'reg-password',
        'profile-current-password',
        'profile-new-password',
        'profile-confirm-password'
    ];

    passwordIds.forEach((id) => {
        const input = document.getElementById(id);
        if (input) input.type = 'password';

        const toggleBtn = document.querySelector(`[data-password-toggle="${id}"]`);
        const icon = toggleBtn?.querySelector('i');
        if (icon) {
            icon.classList.remove('fa-eye-slash');
            icon.classList.add('fa-eye');
        }
        if (toggleBtn) {
            toggleBtn.setAttribute('aria-label', 'Show password');
            toggleBtn.setAttribute('title', 'Show password');
        }
    });
}

function showLoadingAnimation(title = 'Loading Dashboard...', subtitle = 'Please wait a moment...') {
    document.getElementById('loading-title').textContent = title;
    document.getElementById('loading-subtitle').textContent = subtitle;
    document.getElementById('loading-overlay').classList.remove('hidden');
}

function hideLoadingAnimation() {
    document.getElementById('loading-overlay').classList.add('hidden');
}

function showStarterView() {
    document.getElementById('app-view').classList.add('hidden');
    document.getElementById('app-view').classList.remove('flex');
    document.getElementById('starter-view').classList.remove('hidden');
}

function openAuthModal(mode) {
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const titleEl = document.getElementById('auth-modal-title');
    const subtitleEl = document.getElementById('auth-modal-subtitle');

    hideAuthAlert();
    hideResendVerifyBox();
    resetAllPasswordVisibility();

    if (mode === 'register') {
        titleEl.textContent = 'Create Account';
        subtitleEl.textContent = 'Pick a unique username and verify your email';
        registerForm.classList.remove('hidden');
        loginForm.classList.add('hidden');
        handleLiveUsernameInput(document.getElementById('reg-username').value);
    } else {
        titleEl.textContent = 'Sign In';
        subtitleEl.textContent = 'Sign in with your verified username or email';
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
    }

    document.getElementById('auth-modal').classList.remove('hidden');
}

function closeAuthModal() {
    document.getElementById('auth-modal').classList.add('hidden');
    document.getElementById('login-form').classList.add('hidden');
    document.getElementById('register-form').classList.add('hidden');
    hideAuthAlert();
    hideResendVerifyBox();
    resetAllPasswordVisibility();
}

function showAuthAlert(message, isError = true) {
    const alertBox = document.getElementById('auth-alert');
    alertBox.textContent = message;
    alertBox.classList.remove('hidden', 'bg-red-100', 'text-red-700', 'bg-emerald-100', 'text-emerald-700');
    alertBox.classList.add(isError ? 'bg-red-100' : 'bg-emerald-100', isError ? 'text-red-700' : 'text-emerald-700');
}

function hideAuthAlert() {
    document.getElementById('auth-alert').classList.add('hidden');
}

function showResendVerifyBox() {
    document.getElementById('resend-verify-box').classList.remove('hidden');
}

function hideResendVerifyBox() {
    document.getElementById('resend-verify-box').classList.add('hidden');
}

async function resendVerificationLink() {
    if (!pendingUnverifiedUser) return;
    showLoadingAnimation('Sending Verification Link...', 'Dispatching activation email to your inbox.');
    try {
        await pendingUnverifiedUser.sendEmailVerification();
        hideLoadingAnimation();
        showAuthAlert(`Verification link resent to ${pendingUnverifiedUser.email}. Check your inbox or spam folder.`, false);
    } catch (err) {
        hideLoadingAnimation();
        showAuthAlert(err.message || 'Could not resend verification email. Please wait a moment and try again.');
    }
}

function isAdminUserProfile(profile = {}, identifier = '') {
    const role = (profile.role || '').toString().toLowerCase();
    const uname = (profile.username || profile.usernameLower || '').toString().toLowerCase();
    const idLower = (identifier || '').toString().trim().toLowerCase();
    return role === 'admin' || uname === 'admin@1' || idLower === 'admin@1';
}

function forceShowAdminSectionFallback() {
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

    ['content-missions', 'content-collection', 'content-friends', 'content-leaderboard', 'content-profile']
        .forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });

    let adminSec = document.getElementById('content-admin');
    const mainEl = document.querySelector('#app-view main') || document.querySelector('main');
    if (!adminSec && mainEl) {
        adminSec = document.createElement('section');
        adminSec.id = 'content-admin';
        adminSec.className = 'space-y-4 bg-white rounded-2xl border border-slate-200 p-6';
        adminSec.innerHTML = `
            <h2 class="text-lg font-extrabold text-slate-800">Admin Verification Console</h2>
            <p class="text-xs text-slate-500">Add #content-admin to index.html to view the full verification queue.</p>
            <div id="admin-queue-list"></div>
        `;
        mainEl.appendChild(adminSec);
    }
    if (adminSec) adminSec.classList.remove('hidden');

    const greeting = document.getElementById('header-user-greeting');
    if (greeting) greeting.textContent = 'Admin Verification Console • admin@1';
}

function routeAuthenticatedUser(accountData, identifier = '') {
    const isAdmin = isAdminUserProfile(accountData, identifier);
    if (isAdmin) {
        if (!window.state) window.state = {};
        window.state.isAdmin = true;
        window.state.currentUser = { ...accountData, role: 'admin', username: 'admin@1' };

        if (typeof activateAdminDashboardView === 'function') {
            activateAdminDashboardView();
        } else {
            forceShowAdminSectionFallback();
        }

        setTimeout(() => {
            if (typeof activateAdminDashboardView === 'function') {
                activateAdminDashboardView();
            } else {
                forceShowAdminSectionFallback();
            }
        }, 250);
        return;
    }

    if (window.state) {
        window.state.isAdmin = false;
    }
    const adminSec = document.getElementById('content-admin');
    if (adminSec) adminSec.classList.add('hidden');
    const tabBar = document.getElementById('dashboard-tab-bar');
    if (tabBar) tabBar.classList.remove('hidden');

    enterDashboard(accountData);
}

async function resolveEmailFromIdentifier(identifier) {
    const trimmed = identifier.trim();
    if (!trimmed) return null;

    if (trimmed.includes('@')) return trimmed.toLowerCase();

    const usernameKey = normalizeUsername(trimmed);
    if (!usernameKey) return null;

    if (isFirebaseConfigured && firebaseDb) {
        try {
            const doc = await firebaseDb.collection('usernames').doc(usernameKey).get();
            if (doc.exists && doc.data()?.email) {
                return String(doc.data().email).trim().toLowerCase();
            }
        } catch (err) {
            console.warn('Username lookup fallback:', err);
        }
    }

    const users = getUsersRegistry();
    const matchedUser = Object.values(users).find(u => normalizeUsername(u.username || '') === usernameKey);
    return matchedUser && matchedUser.email ? matchedUser.email.toLowerCase() : null;
}

async function handleRegister(event) {
    event.preventDefault();
    clearTimeout(usernameCheckTimer);
    hideAuthAlert();
    hideResendVerifyBox();
    pendingUnverifiedUser = null;

    const usernameCheck = validateUsernameFormat(document.getElementById('reg-username').value);
    const emailCheck = validateEmailInput(document.getElementById('reg-email').value);
    const passwordCheck = validateStrongPassword(document.getElementById('reg-password').value);

    if (!usernameCheck.ok) return showAuthAlert(usernameCheck.message);
    if (!emailCheck.ok) return showAuthAlert(emailCheck.message);
    if (!passwordCheck.ok) return showAuthAlert(passwordCheck.message);

    const consentCheck = validateRegistrationConsents();
    if (!consentCheck.valid) return showAuthAlert(consentCheck.message);

    const rawUsername = usernameCheck.username;
    const usernameKey = usernameCheck.key;
    const email = emailCheck.email;
    const password = document.getElementById('reg-password').value;
    const submitBtn = document.getElementById('register-submit-btn');
    const joinedAt = new Date().toISOString();
    const todayLocal = typeof getLocalDateKey === 'function'
        ? getLocalDateKey()
        : new Date().toLocaleDateString('en-CA');

    submitBtn.disabled = true;
    showLoadingAnimation('Creating Your Account...', 'Checking username availability and setting up your profile.');

    try {
        const availability = await checkUsernameAvailability(usernameKey);
        if (!availability.available) {
            hideLoadingAnimation();
            liveUsernameState = { status: 'taken', key: usernameKey };
            setUsernameLiveStatus('Username has been taken. Please choose another.', 'taken');
            showAuthAlert('Username has been taken. Please choose a different username.');
            return;
        }

        if (isFirebaseConfigured && firebaseAuth && firebaseDb) {
            showLoadingAnimation('Registering & Sending Verification...', 'Sending activation link to your Gmail.');
            const cred = await firebaseAuth.createUserWithEmailAndPassword(email, password);
            await cred.user.updateProfile({ displayName: rawUsername });

            const profileData = {
                uid: cred.user.uid,
                username: rawUsername,
                usernameLower: usernameKey,
                nickname: rawUsername,
                avatarUrl: '',
                joinedAt,
                lastActiveDate: todayLocal,
                email,
                role: 'user',
                xp: 0,
                streak: 1,
                completedMissions: [],
                ...consentCheck.consents
            };

            await firebaseDb.collection('usernames').doc(usernameKey).set({ email, uid: cred.user.uid, username: rawUsername });
            await firebaseDb.collection('users').doc(cred.user.uid).set(profileData);
            await firebaseDb.collection('publicProfiles').doc(cred.user.uid).set({
                uid: cred.user.uid,
                username: rawUsername,
                usernameLower: usernameKey,
                nickname: rawUsername,
                avatarUrl: '',
                activeTitle: 'Seedling Starter',
                xp: 0,
                level: 1,
                streak: 1,
                joinedAt,
                updatedAt: joinedAt
            }, { merge: true });

            await cred.user.sendEmailVerification();
            pendingUnverifiedUser = cred.user;
            await firebaseAuth.signOut();

            hideLoadingAnimation();
            showResendVerifyBox();
            showAuthAlert(`Verification link sent to ${email}! Open your email/Gmail, click the activation link, then sign in with "I have an account".`, false);
            return;
        }

        const users = getUsersRegistry();
        if (users[email]) {
            hideLoadingAnimation();
            showAuthAlert('An account with this email already exists. Click "I have an account" to sign in.');
            return;
        }

        const newAccount = {
            username: rawUsername,
            usernameLower: usernameKey,
            nickname: rawUsername,
            avatarUrl: '',
            joinedAt,
            lastActiveDate: todayLocal,
            email,
            role: 'user',
            xp: 0,
            streak: 1,
            completedMissions: [],
            ...consentCheck.consents
        };
        users[email] = newAccount;
        saveUsersRegistry(users);
        localStorage.setItem('gj_active_email', email);

        showLoadingAnimation('Account Ready!', 'Loading your GreenJourney dashboard...');
        await new Promise(resolve => setTimeout(resolve, 650));
        closeAuthModal();
        enterDashboard(newAccount);
        hideLoadingAnimation();
    } catch (err) {
        hideLoadingAnimation();
        showAuthAlert(err.message || 'Could not create account. Please try again.');
    } finally {
        submitBtn.disabled = false;
    }
}

async function handleLogin(event) {
    event.preventDefault();
    hideAuthAlert();
    hideResendVerifyBox();
    pendingUnverifiedUser = null;

    const identifier = document.getElementById('login-identifier').value.trim();
    const password = document.getElementById('login-password').value;
    const submitBtn = document.getElementById('login-submit-btn');

    const idAttemptKey = normalizeAttemptKey(identifier);
    const idLock = getLockoutStatus(idAttemptKey);
    if (idLock.locked) {
        return showAuthAlert(
            `Maximum login attempts (${MAX_LOGIN_ATTEMPTS}) reached. Please try again in ${formatRemainingTime(idLock.remainingMs)}.`
        );
    }

    submitBtn.disabled = true;
    showLoadingAnimation('Signing You In...', 'Verifying credentials and loading your dashboard.');

    let resolvedEmail = null;

    try {
        resolvedEmail = await resolveEmailFromIdentifier(identifier);
        if (!resolvedEmail) {
            hideLoadingAnimation();
            return showAuthAlert('No account found for that username or email. If you used a username, try signing in with your email address.');
        }

        const emailAttemptKey = normalizeAttemptKey(identifier, resolvedEmail);
        const emailLock = getLockoutStatus(emailAttemptKey);
        if (emailLock.locked) {
            hideLoadingAnimation();
            return showAuthAlert(
                `Maximum login attempts (${MAX_LOGIN_ATTEMPTS}) reached for this account. Please try again in ${formatRemainingTime(emailLock.remainingMs)}.`
            );
        }

        if (isFirebaseConfigured && firebaseAuth && firebaseDb) {
            const cred = await firebaseAuth.signInWithEmailAndPassword(resolvedEmail, password);
            await cred.user.reload();

            const userDoc = await firebaseDb.collection('users').doc(cred.user.uid).get();
            const firestoreData = userDoc.exists ? userDoc.data() : {};
            const isAdminUser = isAdminUserProfile(firestoreData, identifier);

            if (!cred.user.emailVerified && !isAdminUser) {
                pendingUnverifiedUser = cred.user;
                await firebaseAuth.signOut();
                hideLoadingAnimation();
                showResendVerifyBox();
                return showAuthAlert(`Please activate your account first by clicking the verification link sent to ${resolvedEmail}.`);
            }

            clearLoginAttempts(idAttemptKey);
            clearLoginAttempts(emailAttemptKey);

            const users = getUsersRegistry();
            const localRecord = { ...(users[resolvedEmail] || {}) };
            delete localRecord.password;
            const fallbackUsername = cred.user.displayName || localRecord.username || resolvedEmail.split('@')[0];
            const joinedAt = firestoreData.joinedAt || localRecord.joinedAt || cred.user.metadata?.creationTime || new Date().toISOString();

            const accountData = {
                ...localRecord,
                ...firestoreData,
                uid: cred.user.uid,
                email: resolvedEmail,
                username: firestoreData.username || localRecord.username || (isAdminUser ? 'admin@1' : fallbackUsername),
                nickname: firestoreData.nickname || localRecord.nickname || (isAdminUser ? 'System Admin' : fallbackUsername),
                avatarUrl: firestoreData.avatarUrl || localRecord.avatarUrl || '',
                role: isAdminUser ? 'admin' : (firestoreData.role || 'user'),
                joinedAt
            };
            delete accountData.password;

            users[resolvedEmail] = accountData;
            saveUsersRegistry(users);
            localStorage.setItem('gj_active_email', resolvedEmail);

            showLoadingAnimation(
                isAdminUser ? 'Admin Verified!' : 'Welcome Back!',
                isAdminUser ? 'Opening Admin Verification Dashboard...' : 'Opening your GreenJourney dashboard...'
            );
            await new Promise(resolve => setTimeout(resolve, 550));
            closeAuthModal();
            routeAuthenticatedUser(accountData, identifier);
            hideLoadingAnimation();
            return;
        }

        hideLoadingAnimation();
        return showAuthAlert('Authentication service is unavailable. Please try again later.');
    } catch (err) {
        hideLoadingAnimation();

        if (isWrongPasswordError(err)) {
            const emailAttemptKey = normalizeAttemptKey(identifier, resolvedEmail);
            const failId = recordFailedLoginAttempt(idAttemptKey);
            const failEmail = resolvedEmail ? recordFailedLoginAttempt(emailAttemptKey) : failId;
            const lockedNow = failId.locked || failEmail.locked;
            const remainingMs = Math.max(failId.remainingMs || 0, failEmail.remainingMs || 0);
            const attemptsLeft = Math.min(failId.attemptsLeft, failEmail.attemptsLeft);

            if (lockedNow) {
                return showAuthAlert(
                    `Incorrect password. Please try again. Maximum login attempts (${MAX_LOGIN_ATTEMPTS}) reached — try again in ${formatRemainingTime(remainingMs)}.`
                );
            }
            return showAuthAlert(
                `Incorrect password. Please try again (${attemptsLeft} ${attemptsLeft === 1 ? 'attempt' : 'attempts'} remaining).`
            );
        }

        showAuthAlert(err.message || 'Sign in failed. Check your credentials.');
    } finally {
        submitBtn.disabled = false;
    }
}

async function handleLogout() {
    showLoadingAnimation('Signing Out...', 'Saving your session and returning to starter page.');
    if (isFirebaseConfigured && firebaseAuth) {
        try { await firebaseAuth.signOut(); } catch (err) { console.error("Sign out error:", err); }
    }
    localStorage.removeItem('gj_active_email');
    if (window.state) {
        window.state.currentUser = null;
        window.state.isAdmin = false;
    }
    const adminSec = document.getElementById('content-admin');
    if (adminSec) adminSec.classList.add('hidden');
    const tabBar = document.getElementById('dashboard-tab-bar');
    if (tabBar) tabBar.classList.remove('hidden');

    document.getElementById('login-form').reset();
    document.getElementById('register-form').reset();
    resetAllPasswordVisibility();
    handleLiveUsernameInput('');
    showStarterView();
    hideLoadingAnimation();
}

window.addEventListener('DOMContentLoaded', () => {
    if (isFirebaseConfigured && firebaseAuth && firebaseDb) {
        firebaseAuth.onAuthStateChanged(async (user) => {
            if (user) {
                const doc = await firebaseDb.collection('users').doc(user.uid).get();
                const docData = doc.exists ? (doc.data() || {}) : {};
                const isAdminUser = isAdminUserProfile(docData, user.email);

                if (!user.emailVerified && !isAdminUser) return;

                showLoadingAnimation('Restoring Session...', 'Loading your GreenJourney dashboard.');
                const users = getUsersRegistry();
                const localRecord = { ...(users[user.email] || {}) };
                delete localRecord.password;
                const fallbackUsername = user.displayName || localRecord.username || user.email.split('@')[0];
                const data = {
                    ...localRecord,
                    ...docData,
                    uid: user.uid,
                    email: user.email,
                    username: docData.username || localRecord.username || (isAdminUser ? 'admin@1' : fallbackUsername),
                    nickname: docData.nickname || localRecord.nickname || (isAdminUser ? 'System Admin' : fallbackUsername),
                    avatarUrl: docData.avatarUrl || localRecord.avatarUrl || '',
                    role: isAdminUser ? 'admin' : (docData.role || 'user'),
                    joinedAt: docData.joinedAt || localRecord.joinedAt || user.metadata?.creationTime || new Date().toISOString()
                };
                delete data.password;
                routeAuthenticatedUser(data, user.email);
                hideLoadingAnimation();
            }
        });
        return;
    }

    const activeEmail = localStorage.getItem('gj_active_email');
    const users = getUsersRegistry();
    if (activeEmail && users[activeEmail]) {
        const cleanAccount = { ...users[activeEmail] };
        delete cleanAccount.password;
        routeAuthenticatedUser(cleanAccount, activeEmail);
    }
});