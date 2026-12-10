function showProfileAlert(message, isError = true) {
    const box = document.getElementById('profile-alert');
    box.textContent = message;
    box.classList.remove('hidden', 'bg-red-100', 'text-red-700', 'bg-emerald-100', 'text-emerald-700');
    box.classList.add(isError ? 'bg-red-100' : 'bg-emerald-100', isError ? 'text-red-700' : 'text-emerald-700');
}

function hideProfileAlert() {
    document.getElementById('profile-alert').classList.add('hidden');
}

function formatJourneyDate(isoOrDateStr) {
    if (!isoOrDateStr) return 'Today';
    const parsed = new Date(isoOrDateStr);
    if (Number.isNaN(parsed.getTime())) return 'Today';
    return parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function applyAvatarToUI(avatarUrl, displayName) {
    const initial = (displayName || 'U').trim().charAt(0).toUpperCase() || 'U';
    const headerImg = document.getElementById('header-avatar-img');
    const headerFallback = document.getElementById('header-avatar-fallback');
    const profileImg = document.getElementById('profile-avatar-img');
    const profileFallback = document.getElementById('profile-avatar-fallback');
    const removeBtn = document.getElementById('remove-avatar-btn');

    if (headerFallback) headerFallback.textContent = initial;
    if (profileFallback) profileFallback.textContent = initial;

    if (avatarUrl) {
        if (headerImg) {
            headerImg.src = avatarUrl;
            headerImg.classList.remove('hidden');
        }
        if (headerFallback) headerFallback.classList.add('hidden');

        if (profileImg) {
            profileImg.src = avatarUrl;
            profileImg.classList.remove('hidden');
        }
        if (profileFallback) profileFallback.classList.add('hidden');

        if (removeBtn) removeBtn.classList.remove('hidden');
    } else {
        if (headerImg) {
            headerImg.classList.add('hidden');
            headerImg.removeAttribute('src');
        }
        if (headerFallback) headerFallback.classList.remove('hidden');

        if (profileImg) {
            profileImg.classList.add('hidden');
            profileImg.removeAttribute('src');
        }
        if (profileFallback) profileFallback.classList.remove('hidden');

        if (removeBtn) removeBtn.classList.add('hidden');
    }

    if (typeof syncHeaderAvatar === 'function') {
        syncHeaderAvatar();
    }
}

function renderTitleOptions() {
    const select = document.getElementById('profile-title-select');
    if (!select) return;

    const unlockedTitles = state.titles.filter(t => t.unlocked(state));
    if (!unlockedTitles.some(t => t.name === state.activeTitle)) {
        state.activeTitle = unlockedTitles[0]?.name || 'Seedling Starter';
    }

    select.innerHTML = '';
    state.titles.forEach(titleObj => {
        const isUnlocked = titleObj.unlocked(state);
        const opt = document.createElement('option');
        opt.value = titleObj.name;
        opt.disabled = !isUnlocked;
        opt.selected = titleObj.name === state.activeTitle;
        opt.textContent = isUnlocked
            ? titleObj.name
            : `${titleObj.name} (Locked — ${titleObj.reqText})`;
        select.appendChild(opt);
    });

    const hint = document.getElementById('profile-title-hint');
    if (hint) {
        hint.textContent = `${unlockedTitles.length} / ${state.titles.length} titles unlocked through your progress.`;
    }
}

function renderProfile() {
    if (!state.currentUser) return;

    const fallbackName = state.currentUser.email.split('@')[0];
    const nickname = state.currentUser.nickname || state.currentUser.username || fallbackName;
    const username = (state.currentUser.username || fallbackName).replace(/^@+/, '');
    const avatarUrl = state.currentUser.avatarUrl || state.currentUser.avatar || '';
    const currentTitle = state.activeTitle || 'Seedling Starter';

    applyAvatarToUI(avatarUrl, nickname);

    document.getElementById('profile-display-nickname').textContent = nickname;
    document.getElementById('profile-display-username').textContent = username;
    const usernameInput = document.getElementById('profile-username-input');
    if (usernameInput) usernameInput.value = username;
    const titleBadge = document.getElementById('profile-title-badge');
    if (titleBadge) titleBadge.textContent = currentTitle;
    document.getElementById('profile-display-email').textContent = state.currentUser.email;
    document.getElementById('profile-level-pill').textContent = `Level ${state.level}`;
    document.getElementById('profile-journey-start').textContent = formatJourneyDate(state.currentUser.joinedAt);
    document.getElementById('profile-streak-inline').textContent = `${state.streak} ${state.streak === 1 ? 'Day' : 'Days'}`;

    document.getElementById('profile-nickname-input').value = nickname;
    renderTitleOptions();

    const unlockedCompanions = state.characters.filter(c => state.level >= c.reqLevel).length;
    document.getElementById('stat-total-xp').textContent = `${state.xp} XP`;
    document.getElementById('stat-current-level').textContent = `Lvl ${state.level}`;
    document.getElementById('stat-missions-done').textContent = `${state.completedMissions.length} / ${state.missions.length}`;
    document.getElementById('stat-companions-unlocked').textContent = `${unlockedCompanions} / ${state.characters.length}`;

    const grid = document.getElementById('profile-achievements-grid');
    grid.innerHTML = '';
    let unlockedCount = 0;

    state.achievements.forEach(item => {
        const unlocked = item.check(state);
        if (unlocked) unlockedCount++;

        const card = document.createElement('div');
        card.className = `p-3.5 rounded-xl border ${unlocked ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-slate-50 opacity-65'} flex items-start gap-3`;
        card.innerHTML = `
            <div class="text-2xl ${unlocked ? '' : 'grayscale'}">${item.icon}</div>
            <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-1">
                    <h4 class="font-bold text-xs text-slate-800 truncate">${item.title}</h4>
                    <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${unlocked ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-500'}">
                        ${unlocked ? 'Unlocked' : 'Locked'}
                    </span>
                </div>
                <p class="text-[11px] text-slate-500 mt-1 leading-snug">${item.desc}</p>
            </div>
        `;
        grid.appendChild(card);
    });

    document.getElementById('profile-achievement-count').textContent = `${unlockedCount} / ${state.achievements.length} Badges Unlocked`;
}

function compressImageToDataUrl(file, maxSize = 240, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > maxSize) {
                        height = Math.round((height * maxSize) / width);
                        width = maxSize;
                    }
                } else if (height > maxSize) {
                    width = Math.round((width * maxSize) / height);
                    height = maxSize;
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = reject;
            img.src = reader.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

async function handleProfilePictureChange(inputEl) {
    const file = inputEl.files[0];
    if (!file || !state.currentUser) return;

    hideProfileAlert();
    showLoadingAnimation('Updating Profile Picture...', 'Resizing and saving your new avatar.');

    try {
        const dataUrl = await compressImageToDataUrl(file, 240, 0.82);
        state.currentUser.avatarUrl = dataUrl;
        state.currentUser.avatar = dataUrl;
        saveData();
        renderProfile();
        if (typeof syncMyXpToPublicLeaderboard === 'function') {
            syncMyXpToPublicLeaderboard();
        }
        hideLoadingAnimation();
        showProfileAlert('Profile picture updated!', false);
    } catch (err) {
        hideLoadingAnimation();
        showProfileAlert('Could not process that image. Please try a JPG or PNG photo.');
    } finally {
        inputEl.value = '';
    }
}

function handleRemoveProfilePicture() {
    if (!state.currentUser) return;
    hideProfileAlert();
    state.currentUser.avatarUrl = '';
    state.currentUser.avatar = '';
    saveData();
    renderProfile();
    if (typeof syncMyXpToPublicLeaderboard === 'function') {
        syncMyXpToPublicLeaderboard();
    }
    showProfileAlert('Profile picture removed; reverted to your initial letter.', false);
}

function handleSaveNickname(event) {
    event.preventDefault();
    if (!state.currentUser) return;
    hideProfileAlert();

    const rawNickname = document.getElementById('profile-nickname-input').value.trim();
    if (rawNickname.length < 2 || rawNickname.length > 30) {
        return showProfileAlert('Nickname must be between 2 and 30 characters.');
    }

    const titleSelect = document.getElementById('profile-title-select');
    const chosenTitle = titleSelect ? titleSelect.value : state.activeTitle;
    const isValidTitle = state.titles.some(t => t.name === chosenTitle && t.unlocked(state));

    state.currentUser.nickname = rawNickname;
    if (isValidTitle) {
        state.activeTitle = chosenTitle;
        state.currentUser.activeTitle = chosenTitle;
    }

    saveData();
    calculateLevel();
    renderLeaderboard();
    renderProfile();
    showProfileAlert('Nickname and title updated!', false);
}

let topToastTimer = null;

function hideTopToast() {
    const toast = document.getElementById('top-toast-notification');
    if (toast) {
        toast.classList.add('hidden');
    }
    if (topToastTimer) {
        clearTimeout(topToastTimer);
        topToastTimer = null;
    }
}

function showTopToast(message, isError = true, durationMs = 4000) {
    const toast = document.getElementById('top-toast-notification');
    const card = document.getElementById('top-toast-card');
    const msgEl = document.getElementById('top-toast-message');
    const iconEl = document.getElementById('top-toast-icon');

    if (!toast || !card || !msgEl) {
        showProfileAlert(message, isError);
        return;
    }

    msgEl.textContent = message;

    card.classList.remove(
        'bg-red-600', 'text-white', 'border-red-700',
        'bg-emerald-600', 'border-emerald-700'
    );

    if (isError) {
        card.classList.add('bg-red-600', 'text-white', 'border-red-700');
        if (iconEl) iconEl.className = 'fa-solid fa-circle-exclamation mt-0.5 shrink-0';
    } else {
        card.classList.add('bg-emerald-600', 'text-white', 'border-emerald-700');
        if (iconEl) iconEl.className = 'fa-solid fa-circle-check mt-0.5 shrink-0';
    }

    toast.classList.remove('hidden');

    if (topToastTimer) {
        clearTimeout(topToastTimer);
    }
    topToastTimer = setTimeout(() => {
        hideTopToast();
    }, durationMs);
}

async function handleChangePassword(event) {
    event.preventDefault();
    if (!state.currentUser) return;
    hideProfileAlert();
    hideTopToast();

    const currentPassword = document.getElementById('profile-current-password').value;
    const newPassword = document.getElementById('profile-new-password').value;
    const confirmPassword = document.getElementById('profile-confirm-password').value;

    if (newPassword !== confirmPassword) {
        return showTopToast('New password and confirmation do not match.', true);
    }
    const strengthCheck = validateStrongPassword(newPassword);
    if (!strengthCheck.ok) {
        return showTopToast(strengthCheck.message, true);
    }
    if (currentPassword === newPassword) {
        return showTopToast('New password must be different from your current password.', true);
    }

    showLoadingAnimation('Updating Password...', 'Verifying your current password and saving changes.');

    try {
        if (isFirebaseConfigured && firebaseAuth && firebaseAuth.currentUser) {
            const user = firebaseAuth.currentUser;
            const credential = firebase.auth.EmailAuthProvider.credential(user.email, currentPassword);
            await user.reauthenticateWithCredential(credential);
            await user.updatePassword(newPassword);

            document.getElementById('profile-current-password').value = '';
            document.getElementById('profile-new-password').value = '';
            document.getElementById('profile-confirm-password').value = '';
            hideLoadingAnimation();
            showTopToast('Password changed successfully!', false);
            return;
        }

        hideLoadingAnimation();
        return showTopToast('Password updates require an active authenticated session.', true);
    } catch (err) {
        hideLoadingAnimation();
        showTopToast(err.message || 'Could not change password. Verify your current password and try again.', true);
    }
}