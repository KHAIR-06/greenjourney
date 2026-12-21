function cleanFriendUsername(rawInput) {
    return rawInput.trim().replace(/^@+/, '').toLowerCase();
}

function sanitizeFirestorePayload(obj) {
    if (Array.isArray(obj)) {
        return obj.map(sanitizeFirestorePayload);
    }
    if (obj && typeof obj === 'object') {
        const cleaned = {};
        Object.keys(obj).forEach((key) => {
            const val = obj[key];
            if (val !== undefined) {
                cleaned[key] = sanitizeFirestorePayload(val);
            }
        });
        return cleaned;
    }
    return obj;
}

function showFriendsAlert(message, isError = true) {
    const box = document.getElementById('friends-alert');
    if (!box) return;
    box.textContent = message;
    box.classList.remove('hidden', 'bg-red-100', 'text-red-700', 'bg-emerald-100', 'text-emerald-700');
    box.classList.add(isError ? 'bg-red-100' : 'bg-emerald-100', isError ? 'text-red-700' : 'text-emerald-700');
}

function hideFriendsAlert() {
    const box = document.getElementById('friends-alert');
    if (box) box.classList.add('hidden');
}

function getFriendLevelXpCap(level) {
    const lvl = Math.max(1, Math.floor(Number(level || 1)));
    if (typeof getXpRequiredForLevelUp === 'function') return getXpRequiredForLevelUp(lvl);
    if (typeof getXpRequiredForLevel === 'function') return getXpRequiredForLevel(lvl);
    if (typeof getNextLevelXp === 'function') return getNextLevelXp(lvl);
    return 40 + (lvl - 1) * 20;
}

function computeFriendLevelFromXp(xp) {
    const safeXp = Math.max(0, Number(xp || 0));
    if (typeof computeLevelFromTotalXp === 'function') {
        return computeLevelFromTotalXp(safeXp).level;
    }
    if (typeof calculateLevelFromXp === 'function') return calculateLevelFromXp(safeXp);

    let remaining = safeXp;
    let level = 1;
    let needed = 40;
    while (remaining >= needed) {
        remaining -= needed;
        level += 1;
        needed = 40 + (level - 1) * 20;
    }
    return level;
}

function getFriendXpProgress(xp) {
    const safeXp = Math.max(0, Number(xp || 0));
    if (typeof computeLevelFromTotalXp === 'function') {
        return computeLevelFromTotalXp(safeXp);
    }

    let remaining = safeXp;
    let level = 1;
    let needed = 40;
    let cumulative = 0;

    while (remaining >= needed) {
        remaining -= needed;
        cumulative += needed;
        level += 1;
        needed = 40 + (level - 1) * 20;
    }

    return {
        level,
        xpIntoLevel: remaining,
        xpForNextLevel: needed,
        nextLevelTotalXp: cumulative + needed
    };
}

function getFriendTotalFriendsCount(friendObj, docData = {}) {
    if (Array.isArray(docData.friends)) return docData.friends.length;
    if (typeof docData.friendsCount === 'number') return docData.friendsCount;
    if (Array.isArray(friendObj?.friends)) return friendObj.friends.length;
    if (typeof friendObj?.friendsCount === 'number') return friendObj.friendsCount;
    return 0;
}

function closeFriendDetailModal() {
    const modal = document.getElementById('friend-detail-modal');
    if (modal) modal.classList.add('hidden');
}

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        closeFriendDetailModal();
    }
});

function matchesUserIdentifier(entry = {}, { uid = '', username = '', email = '' } = {}) {
    const eUid = String(entry?.uid || entry?.id || '').trim();
    const eUser = cleanFriendUsername(String(entry?.username || ''));
    const eEmail = String(entry?.email || '').trim().toLowerCase();

    const targetUid = String(uid || '').trim();
    const targetUser = cleanFriendUsername(String(username || ''));
    const targetEmail = String(email || '').trim().toLowerCase();

    const sameUid = Boolean(targetUid && eUid && targetUid === eUid);
    const sameUser = Boolean(targetUser && eUser && targetUser === eUser);
    const sameEmail = Boolean(targetEmail && eEmail && targetEmail === eEmail);

    return sameUid || sameUser || sameEmail;
}

async function resolveTargetPublicProfileRef(target = {}) {
    if (!isFirebaseConfigured || !firebaseDb) return null;

    const uid = String(target.uid || target.id || '').trim();
    if (uid && !uid.startsWith('demo_') && !uid.startsWith('local_')) {
        return firebaseDb.collection('publicProfiles').doc(uid);
    }

    const usernameLower = cleanFriendUsername(String(target.username || ''));
    if (usernameLower) {
        const unameSnap = await firebaseDb.collection('usernames').doc(usernameLower).get();
        if (unameSnap.exists && unameSnap.data()?.uid) {
            return firebaseDb.collection('publicProfiles').doc(unameSnap.data().uid);
        }
    }

    return null;
}

async function cleanupAcceptedFriendRequestsBetween(userA = {}, userB = {}) {
    if (!isFirebaseConfigured || !firebaseDb) return;

    const uidA = String(userA.uid || '').trim();
    const userAName = cleanFriendUsername(String(userA.username || ''));
    const uidB = String(userB.uid || '').trim();
    const userBName = cleanFriendUsername(String(userB.username || ''));

    const queries = [];
    if (uidA) {
        queries.push(
            firebaseDb.collection('friendRequests').where('fromUid', '==', uidA).get(),
            firebaseDb.collection('friendRequests').where('toUid', '==', uidA).get()
        );
    }
    if (userAName) {
        queries.push(
            firebaseDb.collection('friendRequests').where('fromUsername', '==', userAName).get(),
            firebaseDb.collection('friendRequests').where('toUsername', '==', userAName).get()
        );
    }

    if (!queries.length) return;

    const snaps = await Promise.all(queries);
    const seenDocIds = new Set();
    const deletePromises = [];

    snaps.forEach((snap) => {
        snap.docs.forEach((doc) => {
            if (seenDocIds.has(doc.id)) return;
            seenDocIds.add(doc.id);

            const d = doc.data() || {};
            const fromMatchB = (uidB && d.fromUid === uidB) || (userBName && cleanFriendUsername(d.fromUsername || '') === userBName);
            const toMatchB = (uidB && d.toUid === uidB) || (userBName && cleanFriendUsername(d.toUsername || '') === userBName);

            if (fromMatchB || toMatchB) {
                deletePromises.push(doc.ref.delete().catch((err) => {
                    console.warn('Could not delete friendRequest doc:', doc.id, err);
                }));
            }
        });
    });

    if (deletePromises.length) {
        await Promise.all(deletePromises);
    }
}

async function findUserByUsername(usernameLower) {
    const selfUsername = (state.currentUser?.username || '').toLowerCase();
    if (!usernameLower || usernameLower === selfUsername) {
        return null;
    }

    if (isFirebaseConfigured && firebaseDb) {
        const unameSnap = await firebaseDb.collection('usernames').doc(usernameLower).get();
        if (unameSnap.exists) {
            const uData = unameSnap.data() || {};
            const targetUid = uData.uid;
            if (targetUid) {
                const pubSnap = await firebaseDb.collection('publicProfiles').doc(targetUid).get();
                const d = pubSnap.exists ? (pubSnap.data() || {}) : {};
                const xp = Number(d.xp || 0);
                return {
                    uid: targetUid,
                    username: d.username || uData.username || usernameLower,
                    nickname: d.nickname || d.username || uData.username || usernameLower,
                    title: d.activeTitle || 'Seedling Starter',
                    xp,
                    level: computeFriendLevelFromXp(xp)
                };
            }
        }
    }

    const users = getUsersRegistry();
    const matchedLocal = Object.values(users).find(
        u => (u.username || '').toLowerCase() === usernameLower
    );
    if (matchedLocal) {
        const xp = matchedLocal.xp || 0;
        return {
            uid: matchedLocal.uid || `local_${usernameLower}`,
            username: matchedLocal.username || usernameLower,
            nickname: matchedLocal.nickname || matchedLocal.username || usernameLower,
            title: matchedLocal.activeTitle || 'Seedling Starter',
            xp,
            level: computeFriendLevelFromXp(xp)
        };
    }

    const demoMatch = state.overallUsers.find(
        u => (u.username || '').toLowerCase() === usernameLower
    );
    return demoMatch ? { ...demoMatch } : null;
}

async function syncFriendsAndRequests() {
    if (!state.currentUser) return;
    const myUid = state.currentUser.uid || `local_${(state.currentUser.username || '').toLowerCase()}`;
    const myUsername = (state.currentUser.username || '').toLowerCase();
    const myEmail = (state.currentUser.email || '').toLowerCase();

    if (isFirebaseConfigured && firebaseDb && state.currentUser.uid) {
        try {
            const [inSnap, outSnap, myDocSnap, myPubSnap] = await Promise.all([
                firebaseDb.collection('friendRequests')
                    .where('toUid', '==', myUid)
                    .where('status', '==', 'pending')
                    .get(),
                firebaseDb.collection('friendRequests')
                    .where('fromUid', '==', myUid)
                    .where('status', '==', 'pending')
                    .get(),
                firebaseDb.collection('users').doc(state.currentUser.uid).get(),
                firebaseDb.collection('publicProfiles').doc(state.currentUser.uid).get()
            ]);

            state.incomingRequests = inSnap.docs.map(d => ({ id: d.id, ...d.data() }));
            state.outgoingRequests = outSnap.docs.map(d => ({ id: d.id, ...d.data() }));

            const myDocData = myDocSnap.exists ? (myDocSnap.data() || {}) : {};
            const myPubData = myPubSnap.exists ? (myPubSnap.data() || {}) : {};

            const baseFriends = Array.isArray(myDocData.friends)
                ? myDocData.friends
                : (Array.isArray(state.friends) ? state.friends : []);

            const mergedCandidates = [...baseFriends];
            if (Array.isArray(myPubData.friends)) {
                myPubData.friends.forEach((pf) => {
                    const exists = mergedCandidates.some(f => matchesUserIdentifier(f, {
                        uid: pf.uid,
                        username: pf.username,
                        email: pf.email
                    }));
                    if (!exists) mergedCandidates.push(pf);
                });
            }

            const refreshedFriends = [];
            for (const f of mergedCandidates) {
                if (f.uid && !f.uid.startsWith('demo_') && !f.uid.startsWith('local_')) {
                    const fDoc = await firebaseDb.collection('publicProfiles').doc(f.uid).get();
                    if (fDoc.exists) {
                        const fd = fDoc.data() || {};
                        const theirFriends = Array.isArray(fd.friends) ? fd.friends : null;

                        // Only prune if theirFriends explicitly exists AND is non-empty without us,
                        // preventing a fresh accept from wiping out the sender's list before mutual sync.
                        if (theirFriends && theirFriends.length > 0 && !theirFriends.some(tf => matchesUserIdentifier(tf, {
                            uid: myUid,
                            username: myUsername,
                            email: myEmail
                        }))) {
                            continue;
                        }

                        const xp = fd.xp || 0;
                        refreshedFriends.push(sanitizeFirestorePayload({
                            ...f,
                            uid: f.uid,
                            username: fd.username || f.username || '',
                            nickname: fd.nickname || f.nickname || f.username || '',
                            title: fd.activeTitle || f.title || 'Seedling Starter',
                            xp,
                            level: computeFriendLevelFromXp(xp),
                            streak: fd.streak ?? f.streak ?? 1,
                            avatarUrl: fd.avatarUrl || f.avatarUrl || '',
                            friends: Array.isArray(fd.friends) ? fd.friends : (f.friends || []),
                            friendsCount: typeof fd.friendsCount === 'number' ? fd.friendsCount : (f.friendsCount ?? 0),
                            unlockedAchievements: fd.unlockedAchievements || fd.achievements || f.unlockedAchievements || [],
                            unlockedCompanions: fd.unlockedCompanions || fd.companions || f.unlockedCompanions || [],
                            completedMissions: fd.completedMissions || f.completedMissions || []
                        }));
                    } else {
                        refreshedFriends.push(sanitizeFirestorePayload(f));
                    }
                } else {
                    refreshedFriends.push(sanitizeFirestorePayload(f));
                }
            }

            state.friends = refreshedFriends;

            const currentSavedFriends = Array.isArray(myDocData.friends) ? myDocData.friends : [];
            if (currentSavedFriends.length !== refreshedFriends.length || mergedCandidates.length !== baseFriends.length) {
                await firebaseDb.collection('users').doc(state.currentUser.uid).set({
                    friends: refreshedFriends,
                    friendsCount: refreshedFriends.length
                }, { merge: true });
            }

            saveData();
            renderFriendsSection();
            renderMissions();
            renderLeaderboard();
            return;
        } catch (err) {
            console.warn("Firebase friend sync warning:", err);
        }
    }

    const allLocal = getLocalFriendRequests();
    state.incomingRequests = allLocal.filter(
        r => r.status === 'pending' && (r.toUid === myUid || r.toUsername === myUsername)
    );
    state.outgoingRequests = allLocal.filter(
        r => r.status === 'pending' && (r.fromUid === myUid || r.fromUsername === myUsername)
    );

    renderFriendsSection();
    renderMissions();
    renderLeaderboard();
}

async function handleSendFriendRequest(event) {
    event.preventDefault();
    if (!state.currentUser) return;
    hideFriendsAlert();

    const input = document.getElementById('friend-username-input');
    const rawVal = input.value.trim();

    if (rawVal.includes('@')) {
        return showFriendsAlert('Enter the username (for example: khai123).');
    }

    const targetUsername = cleanFriendUsername(rawVal);
    if (!targetUsername) {
        return showFriendsAlert('Please enter a valid username.');
    }

    const myUsername = (state.currentUser.username || '').toLowerCase();
    if (targetUsername === myUsername) {
        return showFriendsAlert('You cannot send a friend request to your own username.');
    }

    const alreadyFriend = state.friends.some(f => (f.username || '').toLowerCase() === targetUsername);
    if (alreadyFriend) {
        return showFriendsAlert(`${targetUsername} is already in your friend list.`);
    }

    const alreadyPending = state.outgoingRequests.some(r => r.toUsername === targetUsername);
    if (alreadyPending) {
        return showFriendsAlert(`Friend request to ${targetUsername} is already pending.`);
    }

    showLoadingAnimation('Sending Friend Request...', `Looking up username "${targetUsername}"...`);

    try {
        const targetUser = await findUserByUsername(targetUsername);
        hideLoadingAnimation();

        if (!targetUser) {
            return showFriendsAlert(`No user found with username "${targetUsername}".`);
        }

        const myUid = state.currentUser.uid || `local_${myUsername}`;
        const myNickname = state.currentUser.nickname || state.currentUser.username || myUsername;
        const myTitle = state.activeTitle || 'Seedling Starter';

        const requestPayload = sanitizeFirestorePayload({
            fromUid: myUid,
            fromUsername: myUsername,
            fromNickname: myNickname,
            fromTitle: myTitle,
            fromXp: Number(state.xp || 0),
            fromLevel: Number(state.level || 1),
            toUid: targetUser.uid,
            toUsername: targetUsername,
            toNickname: targetUser.nickname,
            toTitle: targetUser.title,
            toXp: Number(targetUser.xp || 0),
            toLevel: Number(targetUser.level || 1),
            status: 'pending',
            createdAt: new Date().toISOString()
        });

        if (isFirebaseConfigured && firebaseDb && state.currentUser.uid) {
            const docRef = await firebaseDb.collection('friendRequests').add(requestPayload);
            state.outgoingRequests.push({ id: docRef.id, ...requestPayload });
        } else {
            const localReqs = getLocalFriendRequests();
            const newId = `req_${Date.now()}`;
            const savedReq = { id: newId, ...requestPayload };
            localReqs.push(savedReq);
            saveLocalFriendRequests(localReqs);
            state.outgoingRequests.push(savedReq);
        }

        input.value = '';
        renderFriendsSection();
        showFriendsAlert(`Friend request sent to ${targetUser.nickname} (${targetUsername})!`, false);
    } catch (err) {
        hideLoadingAnimation();
        console.error("Send friend request error:", err);
        showFriendsAlert(err.message || 'Could not send friend request.');
    }
}

async function handleRespondFriendRequest(requestId, accept) {
    if (!state.currentUser) return;
    hideFriendsAlert();

    const reqObj = state.incomingRequests.find(r => r.id === requestId);
    if (!reqObj) return;

    showLoadingAnimation(
        accept ? 'Accepting Friend Request...' : 'Declining Friend Request...',
        'Updating your friend list in Firebase...'
    );

    let requestSyncWarning = '';

    try {
        if (accept) {
            const exists = state.friends.some(
                f => f.uid === reqObj.fromUid || (f.username || '').toLowerCase() === (reqObj.fromUsername || '').toLowerCase()
            );
            const newFriendEntry = sanitizeFirestorePayload({
                uid: reqObj.fromUid,
                username: reqObj.fromUsername || '',
                nickname: reqObj.fromNickname || reqObj.fromUsername || 'Friend',
                title: reqObj.fromTitle || 'Seedling Starter',
                xp: Number(reqObj.fromXp || 0),
                level: Number(reqObj.fromLevel || 1)
            });

            if (!exists) {
                state.friends.push(newFriendEntry);
            }

            if (isFirebaseConfigured && firebaseDb && state.currentUser.uid) {
                const myUid = state.currentUser.uid;
                const myUsername = (state.currentUser.username || '').toLowerCase();
                const myNickname = state.currentUser.nickname || state.currentUser.username || myUsername;

                await firebaseDb.collection('users').doc(myUid).set(sanitizeFirestorePayload({
                    friends: state.friends,
                    friendsCount: state.friends.length
                }), { merge: true });

                const senderPubRef = await resolveTargetPublicProfileRef({
                    uid: reqObj.fromUid,
                    username: reqObj.fromUsername
                });

                if (senderPubRef) {
                    try {
                        const senderSnap = await senderPubRef.get();
                        const senderData = senderSnap.exists ? (senderSnap.data() || {}) : {};
                        const senderFriends = Array.isArray(senderData.friends) ? [...senderData.friends] : [];
                        if (!senderFriends.some(sf => matchesUserIdentifier(sf, { uid: myUid, username: myUsername }))) {
                            senderFriends.push(sanitizeFirestorePayload({
                                uid: myUid,
                                username: myUsername,
                                nickname: myNickname,
                                title: state.activeTitle || 'Seedling Starter',
                                xp: Number(state.xp || 0),
                                level: Number(state.level || 1)
                            }));
                            await senderPubRef.set(sanitizeFirestorePayload({
                                friends: senderFriends,
                                friendsCount: senderFriends.length
                            }), { merge: true });
                        }
                    } catch (pubErr) {
                        console.warn('Could not sync sender publicProfile friends:', pubErr);
                        requestSyncWarning = 'Friend added, though sender profile sync was restricted.';
                    }
                }
            }
        }

        if (isFirebaseConfigured && firebaseDb && !requestId.startsWith('req_')) {
            try {
                await firebaseDb.collection('friendRequests').doc(requestId).delete();
            } catch (delErr) {
                console.warn('Delete friendRequest failed, attempting status update:', delErr);
                try {
                    await firebaseDb.collection('friendRequests').doc(requestId).update({
                        status: accept ? 'accepted' : 'declined',
                        respondedAt: new Date().toISOString()
                    });
                } catch (updErr) {
                    console.warn('Update friendRequest also failed:', updErr);
                    requestSyncWarning = 'Friend updated, but request cleanup was blocked by Firestore rules.';
                }
            }
        } else {
            const updatedLocal = getLocalFriendRequests().map(r =>
                r.id === requestId ? { ...r, status: accept ? 'accepted' : 'declined' } : r
            );
            saveLocalFriendRequests(updatedLocal);
        }

        state.incomingRequests = state.incomingRequests.filter(r => r.id !== requestId);
        saveData();
        renderFriendsSection();
        renderMissions();
        renderLeaderboard();
        hideLoadingAnimation();

        if (requestSyncWarning) {
            showFriendsAlert(requestSyncWarning, true);
        } else {
            showFriendsAlert(
                accept
                    ? `${reqObj.fromNickname || reqObj.fromUsername} is now your friend! Partner missions and friends leaderboard updated.`
                    : `Declined friend request from ${reqObj.fromNickname || reqObj.fromUsername}.`,
                false
            );
        }
    } catch (err) {
        hideLoadingAnimation();
        console.error("Respond friend request error:", err);
        showFriendsAlert(err.message || 'Could not process friend request.');
    }
}

async function handleRemoveFriend(friendOrUsername) {
    if (!state.currentUser) return;
    hideFriendsAlert();

    const targetObj = (typeof friendOrUsername === 'object' && friendOrUsername !== null)
        ? friendOrUsername
        : (state.friends.find(f =>
            cleanFriendUsername(f.username || '') === cleanFriendUsername(String(friendOrUsername || ''))
        ) || { username: String(friendOrUsername || '') });

    const targetUsername = cleanFriendUsername(targetObj.username || '');
    const targetUid = String(targetObj.uid || targetObj.id || '').trim();
    const targetEmail = String(targetObj.email || '').trim().toLowerCase();
    const displayName = targetObj.nickname || targetUsername || 'Friend';

    const myUid = String(state.currentUser.uid || '').trim();
    const myUsername = cleanFriendUsername(state.currentUser.username || '');
    const myEmail = String(state.currentUser.email || '').trim().toLowerCase();

    state.friends = (state.friends || []).filter(
        f => !matchesUserIdentifier(f, { uid: targetUid, username: targetUsername, email: targetEmail })
    );

    state.incomingRequests = (state.incomingRequests || []).filter(r => !matchesUserIdentifier({
        uid: r.fromUid,
        username: r.fromUsername,
        email: r.fromEmail
    }, { uid: targetUid, username: targetUsername, email: targetEmail }));

    state.outgoingRequests = (state.outgoingRequests || []).filter(r => !matchesUserIdentifier({
        uid: r.toUid,
        username: r.toUsername,
        email: r.toEmail
    }, { uid: targetUid, username: targetUsername, email: targetEmail }));

    saveData();
    renderFriendsSection();
    renderMissions();
    renderLeaderboard();

    if (isFirebaseConfigured && firebaseDb) {
        try {
            if (myUid && !myUid.startsWith('demo_') && !myUid.startsWith('local_')) {
                const myRef = firebaseDb.collection('users').doc(myUid);
                const mySnap = await myRef.get();
                const currentMyFriends = mySnap.exists && Array.isArray(mySnap.data()?.friends)
                    ? mySnap.data().friends
                    : state.friends;
                const updatedMyFriends = currentMyFriends
                    .filter(f => !matchesUserIdentifier(f, { uid: targetUid, username: targetUsername, email: targetEmail }))
                    .map(sanitizeFirestorePayload);

                await myRef.set(sanitizeFirestorePayload({
                    friends: updatedMyFriends,
                    friendsCount: updatedMyFriends.length
                }), { merge: true });
            }

            const targetPubRef = await resolveTargetPublicProfileRef({
                uid: targetUid,
                username: targetUsername
            });

            if (targetPubRef) {
                const targetSnap = await targetPubRef.get();
                const targetData = targetSnap.exists ? (targetSnap.data() || {}) : {};
                const theirFriends = Array.isArray(targetData.friends) ? targetData.friends : [];
                const updatedTheirFriends = theirFriends
                    .filter(tf => !matchesUserIdentifier(tf, { uid: myUid, username: myUsername, email: myEmail }))
                    .map(sanitizeFirestorePayload);

                await targetPubRef.set(sanitizeFirestorePayload({
                    friends: updatedTheirFriends,
                    friendsCount: updatedTheirFriends.length
                }), { merge: true });
            }

            await cleanupAcceptedFriendRequestsBetween(
                { uid: myUid, username: myUsername },
                { uid: targetUid, username: targetUsername }
            );
        } catch (err) {
            console.warn("Mutual unfriend Firestore sync warning:", err);
        }
    }

    showFriendsAlert(`Removed ${displayName} (${targetUsername || targetUid}). Neither of you is friends anymore unless you add/follow again.`, false);
}

async function openFriendProfileModal(friend) {
    const modal = document.getElementById('friend-detail-modal');
    if (!modal || !friend) return;

    modal.classList.remove('hidden');

    modal.onclick = (event) => {
        if (event.target === modal) {
            closeFriendDetailModal();
        }
    };
    const closeBtn = modal.querySelector('button[aria-label="Close friend profile"]');
    if (closeBtn) {
        closeBtn.onclick = (event) => {
            event.stopPropagation();
            closeFriendDetailModal();
        };
    }

    let docData = {};
    if (isFirebaseConfigured && firebaseDb && friend.uid && !friend.uid.startsWith('demo_') && !friend.uid.startsWith('local_')) {
        try {
            const snap = await firebaseDb.collection('publicProfiles').doc(friend.uid).get();
            if (snap.exists) {
                docData = snap.data() || {};
            }
        } catch (err) {
            console.warn('Could not load friend public profile:', err);
        }
    } else {
        const users = getUsersRegistry();
        const match = Object.values(users).find(
            u => (u.uid && u.uid === friend.uid) || (u.username || '').toLowerCase() === (friend.username || '').toLowerCase()
        );
        if (match) docData = match;
    }

    const merged = { ...friend, ...docData };
    const nickname = merged.nickname || merged.username || 'Friend';
    const username = (merged.username || 'player').replace(/^@+/, '');
    const xp = Number(merged.xp || 0);
    const xpProgress = getFriendXpProgress(xp);
    const level = Number(xpProgress.level || computeFriendLevelFromXp(xp));
    const levelCap = xpProgress.xpForNextLevel || getFriendLevelXpCap(level);
    const xpIntoLevel = Number(xpProgress.xpIntoLevel || 0);
    const xpNeeded = Math.max(0, levelCap - xpIntoLevel);
    const progressPct = levelCap > 0
        ? Math.min(100, Math.max(0, Math.round((xpIntoLevel / levelCap) * 100)))
        : 0;
    const friendCount = getFriendTotalFriendsCount(friend, docData);
    const streak = Number(merged.streak || 1);

    const avatarEl = document.getElementById('fdm-avatar');
    if (avatarEl) {
        if (merged.avatarUrl || merged.photoURL) {
            avatarEl.innerHTML = `<img src="${merged.avatarUrl || merged.photoURL}" alt="${nickname}" class="w-full h-full object-cover">`;
        } else {
            avatarEl.textContent = nickname.charAt(0).toUpperCase() || 'F';
        }
    }

    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    setText('fdm-nickname', nickname);
    setText('fdm-username', username);
    setText('fdm-level-badge', `Lvl ${level}`);
    setText('fdm-friends-count', String(friendCount));
    setText('fdm-streak', `${streak} ${streak === 1 ? 'Day' : 'Days'}`);
    setText('fdm-total-xp', `${xp} XP`);
    setText('fdm-xp-fraction', `${xpIntoLevel} / ${levelCap} XP`);
    setText('fdm-xp-remaining', `${xpNeeded} XP to Level ${level + 1}`);

    const xpBar = document.getElementById('fdm-xp-bar');
    if (xpBar) xpBar.style.width = `${progressPct}%`;

    const achListEl = document.getElementById('fdm-achievements-list');
    if (achListEl) {
        const unlockedAch = Array.isArray(merged.unlockedAchievements) ? merged.unlockedAchievements : [];
        const completedCount = Array.isArray(merged.completedMissions) ? merged.completedMissions.length : 0;
        const achItems = [
            { id: 'first_mission', title: 'First Green Step', desc: 'Complete your first mission', done: unlockedAch.includes('first_mission') || completedCount >= 1 },
            { id: 'five_missions', title: 'Habit Builder', desc: 'Complete 5 daily missions', done: unlockedAch.includes('five_missions') || completedCount >= 5 },
            { id: 'ten_missions', title: 'Campus Eco Hero', desc: 'Complete all 10 daily missions', done: unlockedAch.includes('ten_missions') || completedCount >= 10 },
            { id: 'level_three', title: 'Rising Sprout', desc: 'Reach Level 3', done: unlockedAch.includes('level_three') || level >= 3 },
            { id: 'streak_three', title: '3-Day Spark', desc: 'Keep a 3-day streak', done: unlockedAch.includes('streak_three') || streak >= 3 },
            { id: 'first_friend', title: 'Eco Teammate', desc: 'Connect with at least 1 friend', done: unlockedAch.includes('first_friend') || friendCount >= 1 }
        ];

        const doneCount = achItems.filter(a => a.done).length;
        setText('fdm-achievements-count', `${doneCount} / ${achItems.length} unlocked`);

        achListEl.innerHTML = achItems.map(a => `
            <div class="p-3 rounded-xl border flex items-start gap-2.5 ${a.done
                ? 'bg-amber-50/60 border-amber-200 text-slate-800'
                : 'bg-slate-50 border-slate-200 text-slate-400 opacity-75'}">
                <span class="text-base mt-0.5">${a.done ? '🏅' : '🔒'}</span>
                <div class="min-w-0">
                    <div class="text-xs font-bold truncate">${a.title}</div>
                    <div class="text-[11px] leading-snug mt-0.5">${a.desc}</div>
                </div>
            </div>
        `).join('');
    }

    const compListEl = document.getElementById('fdm-companions-list');
    if (compListEl) {
        const rawCompSource = (typeof state !== 'undefined' && Array.isArray(state.characters) && state.characters.length)
            ? state.characters
            : ((Array.isArray(window.ALL_CHARACTERS) && window.ALL_CHARACTERS.length)
                ? window.ALL_CHARACTERS
                : [
                    { id: 'sprout', name: 'Sproutling', icon: '🌱', reqLevel: 1 },
                    { id: 'turtle', name: 'Tide Turtle', icon: '🐢', reqLevel: 2 },
                    { id: 'deer', name: 'Forest Deer', icon: '🦌', reqLevel: 3 },
                    { id: 'otter', name: 'River Otter', icon: '🦦', reqLevel: 4 }
                ]);

        const unlockedComp = Array.isArray(merged.unlockedCompanions)
            ? merged.unlockedCompanions
            : (Array.isArray(merged.companions) ? merged.companions : []);

        const renderedComp = rawCompSource.map((c, idx) => {
            const reqLvl = Number(c.reqLevel ?? c.unlockLevel ?? c.level ?? (idx + 1));
            const compId = String(c.id || '').toLowerCase();
            const compName = String(c.name || '').toLowerCase();

            const inUnlockedList = unlockedComp.some((item) => {
                if (!item) return false;
                if (typeof item === 'string') {
                    const low = item.toLowerCase();
                    return (compId && low === compId) || (compName && low === compName);
                }
                const itemId = String(item.id || '').toLowerCase();
                const itemName = String(item.name || '').toLowerCase();
                return (compId && itemId === compId) || (compName && itemName === compName);
            });

            const unlocked = inUnlockedList || level >= reqLvl;

            return {
                name: c.name || 'Companion',
                emoji: c.icon || c.emoji || '🌱',
                reqLvl,
                unlocked
            };
        });

        const unlockedCount = renderedComp.filter(c => c.unlocked).length;
        setText('fdm-companions-count', `${unlockedCount} / ${renderedComp.length} unlocked`);

        compListEl.innerHTML = renderedComp.map(c => `
            <div class="p-2.5 rounded-xl border text-center ${c.unlocked
                ? 'bg-emerald-50/70 border-emerald-200 text-slate-800'
                : 'bg-slate-50 border-slate-200 text-slate-400 opacity-65'}">
                <div class="text-2xl mb-1">${c.unlocked ? c.emoji : '🔒'}</div>
                <div class="text-xs font-bold truncate">${c.name}</div>
                <div class="text-[10px] font-semibold mt-0.5">${c.unlocked ? 'Unlocked' : `Lvl ${c.reqLvl}`}</div>
            </div>
        `).join('');
    }

    const removeBtn = document.getElementById('fdm-remove-btn');
    if (removeBtn) {
        removeBtn.onclick = async () => {
            await handleRemoveFriend(merged);
            closeFriendDetailModal();
        };
    }
}

function renderFriendsSection() {
    const incomingEl = document.getElementById('incoming-requests-list');
    const outgoingEl = document.getElementById('outgoing-requests-list');
    const friendsListEl = document.getElementById('accepted-friends-list');
    const badgeEl = document.getElementById('friends-count-badge');

    if (!incomingEl || !outgoingEl || !friendsListEl) return;

    if (badgeEl) {
        badgeEl.textContent = `${state.friends.length} ${state.friends.length === 1 ? 'Friend' : 'Friends'}`;
    }

    incomingEl.innerHTML = '';
    if (!state.incomingRequests.length) {
        incomingEl.innerHTML = `<p class="text-xs text-slate-400 py-3 text-center">No pending incoming friend requests.</p>`;
    } else {
        state.incomingRequests.forEach(req => {
            const row = document.createElement('div');
            row.className = 'flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60';
            row.innerHTML = `
                <div>
                    <div class="text-sm font-bold text-slate-800">${req.fromNickname || req.fromUsername}</div>
                    <div class="text-xs text-slate-500 font-mono">${req.fromUsername} • <span class="text-emerald-700 font-sans">${req.fromTitle || 'Seedling Starter'}</span></div>
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" onclick="handleRespondFriendRequest('${req.id}', true)"
                        class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
                        Accept
                    </button>
                    <button type="button" onclick="handleRespondFriendRequest('${req.id}', false)"
                        class="bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
                        Decline
                    </button>
                </div>
            `;
            incomingEl.appendChild(row);
        });
    }

    outgoingEl.innerHTML = '';
    if (!state.outgoingRequests.length) {
        outgoingEl.innerHTML = `<p class="text-xs text-slate-400 py-2">No pending outgoing requests.</p>`;
    } else {
        state.outgoingRequests.forEach(req => {
            const pill = document.createElement('span');
            pill.className = 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200';
            pill.textContent = `${req.toNickname || req.toUsername} (${req.toUsername}) — Pending`;
            outgoingEl.appendChild(pill);
        });
    }

    friendsListEl.className = 'flex flex-wrap gap-3';
    friendsListEl.innerHTML = '';
    if (!state.friends.length) {
        friendsListEl.innerHTML = `<p class="text-xs text-slate-500 py-3 text-center w-full">You have no friends yet. Search a username above to send a request and unlock Partner Missions.</p>`;
    } else {
        state.friends.forEach(friend => {
            const lvl = computeFriendLevelFromXp(friend.xp || 0);
            const title = friend.title || 'Seedling Starter';
            const nickname = friend.nickname || friend.username || 'Friend';

            const box = document.createElement('button');
            box.type = 'button';
            box.className = 'w-full sm:w-64 h-[52px] text-left px-3.5 rounded-xl border border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50 hover:border-emerald-400 transition-colors flex items-center justify-between gap-2 cursor-pointer shrink-0';
            box.innerHTML = `
                <div class="flex items-center gap-1.5 min-w-0">
                    <span class="text-sm font-bold text-slate-800 truncate">${nickname}</span>
                    <span class="text-[11px] font-semibold text-emerald-700 bg-white border border-emerald-200 px-1.5 py-0.5 rounded-full shrink-0">Lvl ${lvl}</span>
                </div>
                <span class="text-[11px] font-medium text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full truncate max-w-[105px] shrink-0">${title}</span>
            `;
            box.addEventListener('click', () => openFriendProfileModal(friend));
            friendsListEl.appendChild(box);
        });
    }
}