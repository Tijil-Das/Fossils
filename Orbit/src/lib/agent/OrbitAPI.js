/**
 * window.__orbit — Complete Orbit App Control API
 *
 * Called by the agent via `run_js("return window.__orbit.something()")`.
 * All methods are synchronous unless they return a Promise.
 * Initialize by calling initOrbitAPI(deps) from App.jsx.
 */

import {
  // Account
  getAccountList, getCurrentAccount, createAccount, switchAccount,
  renameAccount, deleteAccount,
  // Profile / Settings
  getUserProfile, setUserProfile,
  getTheme, setTheme,
  getTimerSettings, setTimerSettings,
  getNavbarMode, setNavbarMode,
  // Notebooks
  getNotebooks, addNotebook, updateNotebook, deleteNotebook,
  getChapters, addChapter, updateChapter, deleteChapter,
  getNotes, addNote, updateNote, deleteNote,
  saveNoteContentAsync, getNoteContent,
  // Planner — Tasks
  getPlannerTasks, addPlannerTask, updatePlannerTask, deletePlannerTask,
  completePlannerTask, getTasksForDate, getUpcomingDeadlines, getOverdueTasks,
  getPlannerStats,
  // Planner — Events
  getPlannerEvents, addPlannerEvent, updatePlannerEvent, deletePlannerEvent,
  getEventsForDate,
  // Planner — Goals
  getPlannerGoals, addPlannerGoal, updatePlannerGoal, deletePlannerGoal,
  getActiveGoals, updateGoalProgress,
  // Music
  getMusicLibrary,
  getPlaylists, createPlaylist, updatePlaylist, deletePlaylist,
  addToPlaylist, removeFromPlaylist,
  // Library (PDF books)
  getLibrary, getFolders, createFolder, renameFolder, deleteFolder,
  // Syllabus
  getSyllabus, getSyllabusConfig, updateChapterStatus,
  // Analytics / Streak
  getStreakSettings, setStreakSettings, updateStreak,
  getAnalyticsAggregates,
  // Study History / Mock Tests
  getStudyHistory, getMockTests, addMockTest, deleteMockTest,
  // Refills
  getRefills, addRefill,
} from '../../utils/store';

// ─── Live deps injected from App.jsx ─────────────────────────────────────────
let _deps = {
  navigate: null,       // (view: string) => void
  playTrack: null,      // (track) => void
  togglePlayPause: null,
  stop: null,
  getAgentContext: null,
};

export function initOrbitAPI(deps) {
  Object.assign(_deps, deps);

  const ipc = window.require?.('electron')?.ipcRenderer;

  window.__orbit = {

    // ── Navigation ─────────────────────────────────────────────────────────────
    /**
     * Navigate to a section of the app.
     * Views: 'dashboard' | 'notebook' | 'music' | 'planner' | 'library' |
     *        'settings' | 'analytics' | 'study' | 'syllabus' | 'game' | 'unwind'
     */
    navigate(view) {
      _deps.navigate?.(view);
      return `Navigated to ${view}`;
    },

    // ── App Context ─────────────────────────────────────────────────────────────
    /** Read current app state (active view, notebook breadcrumb, etc.) */
    getContext() {
      const state = _deps.getAgentContext?.() || {};
      
      // If we are currently in a Note Editor Window, the noteData is in the URL
      const urlParams = new URLSearchParams(window.location.search);
      const noteDataParam = urlParams.get('noteData');
      if (noteDataParam) {
        try {
          const parsed = JSON.parse(decodeURIComponent(noteDataParam));
          state.activeNoteEditor = parsed;
        } catch (_e) {
          try {
             state.activeNoteEditor = JSON.parse(noteDataParam);
          } catch(_e2) {
             // pass
          }
        }
      }
      return state;
    },

    // ── Accounts ───────────────────────────────────────────────────────────────
    getAccounts() { return getAccountList(); },
    getCurrentAccount() { return getCurrentAccount(); },
    createAccount(name) { return createAccount(name); },
    async switchAccount(name) { return switchAccount(name); },
    async renameAccount(oldName, newName) { return renameAccount(oldName, newName); },
    async deleteAccount(name) { return deleteAccount(name); },

    // Passwords (handled via main process IPC)
    async setAccountPassword(accountName, password) {
      if (!ipc) return 'IPC unavailable';
      return ipc.invoke('set-account-password', { accountName, password });
    },
    async changeAccountPassword(accountName, oldPassword, newPassword) {
      if (!ipc) return 'IPC unavailable';
      return ipc.invoke('change-account-password', { accountName, oldPassword, newPassword });
    },
    async removeAccountPassword(accountName, currentPassword) {
      if (!ipc) return 'IPC unavailable';
      return ipc.invoke('remove-account-password', { accountName, password: currentPassword });
    },
    async verifyAccountPassword(accountName, password) {
      if (!ipc) return 'IPC unavailable';
      return ipc.invoke('verify-account-password', { accountName, password });
    },

    // ── Profile / Settings ─────────────────────────────────────────────────────
    getProfile() { return getUserProfile(); },
    setProfile(updates) {
      const current = getUserProfile() || {};
      setUserProfile({ ...current, ...updates });
      return 'Profile updated';
    },
    getTheme() { return getTheme(); },
    setTheme(theme) { setTheme(theme); return `Theme set to ${theme}`; },
    getTimerSettings() { return getTimerSettings(); },
    setTimerSettings(s) { setTimerSettings(s); return 'Timer settings updated'; },
    getNavbarMode() { return getNavbarMode(); },
    setNavbarMode(mode) { setNavbarMode(mode); return `Navbar mode set to ${mode}`; },

    // ── Notebooks ──────────────────────────────────────────────────────────────
    getNotebooks() {
      return getNotebooks().map(nb => ({
        id: nb.id, name: nb.name,
        chapters: (getChapters(nb.id) || []).map(ch => ({
          id: ch.id, name: ch.name,
          noteCount: (getNotes(nb.id, ch.id) || []).length,
        })),
      }));
    },
    createNotebook(name) { return addNotebook(name); },
    renameNotebook(id, name) { return updateNotebook(id, { name }); },
    deleteNotebook(id) { deleteNotebook(id); return `Notebook deleted`; },

    getChapters(notebookId) { return getChapters(notebookId) || []; },
    createChapter(notebookId, name) { return addChapter(notebookId, name); },
    renameChapter(notebookId, chapterId, name) { return updateChapter(notebookId, chapterId, { name }); },
    deleteChapter(notebookId, chapterId) { deleteChapter(notebookId, chapterId); return 'Chapter deleted'; },

    getNotes(notebookId, chapterId) { return getNotes(notebookId, chapterId) || []; },
    createNote(notebookId, chapterId, title, type = 'advanced') {
      return addNote(notebookId, chapterId, title, type);
    },
    renameNote(notebookId, chapterId, noteId, title) {
      return updateNote(notebookId, chapterId, noteId, { title });
    },
    deleteNote(notebookId, chapterId, noteId) {
      deleteNote(notebookId, chapterId, noteId);
      return 'Note deleted';
    },

    /** Write or append to a Basic Note. Creates the note if it does not exist (assuming you provide valid nb/ch IDs). */
    async writeToBasicNote(notebookId, chapterId, noteId, text, replace = false) {
      if (!text) return 'No text provided';
      if (!notebookId || !chapterId || !noteId) return 'Missing ID parameter(s)';

      const existingData = getNoteContent(notebookId, chapterId, noteId);
      let content = existingData?.content || { typedText: '', objects: [], fontFamily: 'Cambria, serif' };

      if (replace) {
        content.typedText = text;
      } else {
        content.typedText = content.typedText ? content.typedText + '\n' + text : text;
      }

      content.modifiedAt = new Date().toISOString();

      try {
        const fullNoteData = {
          notebookId, chapterId, id: noteId,
          title: existingData?.title || 'Untitled Note',
          type: 'basic',
          content
        };
        await saveNoteContentAsync(notebookId, chapterId, noteId, fullNoteData);

        // Notify active NoteEditors to reload the changed data
        if (ipc) {
          ipc.send('broadcast-note-updated', { notebookId, chapterId, noteId, text, replace });
        }

        return `Successfully wrote to note ${noteId}`;
      } catch (err) {
        return `Failed to write to note: ${err.message}`;
      }
    },

    /** Open a note editor window. Searches by title if ids not provided. */
    openNote(noteId, chapterId, notebookId, title, type) {
      if (!ipc) return 'IPC unavailable';
      if (noteId && chapterId && notebookId) {
        ipc.invoke('open-note-window', { noteId, chapterId, notebookId, title, type });
        return `Opened note "${title}". Note ID: ${noteId}, Chapter ID: ${chapterId}, Notebook ID: ${notebookId}`;
      }
      // Search by title keyword
      const hint = (title || '').toLowerCase();
      for (const nb of getNotebooks()) {
        for (const ch of (getChapters(nb.id) || [])) {
          for (const n of (getNotes(nb.id, ch.id) || [])) {
            if (n.title.toLowerCase().includes(hint)) {
              ipc.invoke('open-note-window', {
                noteId: n.id, chapterId: ch.id, notebookId: nb.id,
                title: n.title, type: n.type,
              });
              return `Opened note "${n.title}". Note ID: ${n.id}, Chapter ID: ${ch.id}, Notebook ID: ${nb.id}`;
            }
          }
        }
      }
      return `No note found matching "${title}"`;
    },

    /** Evaluate JavaScript securely on the active Advanced Note window's canvas. */
    async executeNoteCommand(codeString) {
      if (!ipc) return 'IPC unavailable';
      return await ipc.invoke('agent-execute-note-command', { code: codeString });
    },

    /** Search notes across all notebooks/chapters by keyword. */
    searchNotes(query) {
      const q = (query || '').toLowerCase();
      const results = [];
      for (const nb of getNotebooks()) {
        for (const ch of (getChapters(nb.id) || [])) {
          for (const n of (getNotes(nb.id, ch.id) || [])) {
            if (n.title.toLowerCase().includes(q)) {
              results.push({
                noteId: n.id, title: n.title, type: n.type,
                notebook: nb.name, notebookId: nb.id,
                chapter: ch.name, chapterId: ch.id,
              });
            }
          }
        }
      }
      return results;
    },

    // ── Planner ────────────────────────────────────────────────────────────────
    getTasks() { return getPlannerTasks(); },
    getTasksForDate(dateStr) { return getTasksForDate(dateStr); },
    getUpcomingDeadlines(days = 7) { return getUpcomingDeadlines(days); },
    getOverdueTasks() { return getOverdueTasks(); },
    getPlannerStats() { return getPlannerStats(); },

    /**
     * Add a planner task.
     * @param {object} task - { title, description?, subject?, type?, priority?, dueDate?,
     *                          scheduledDate?, scheduledTime?, estimatedMinutes?, subtasks?,
     *                          recurring? }
     */
    addTask(task) { return addPlannerTask(task); },
    updateTask(taskId, updates) { return updatePlannerTask(taskId, updates); },
    deleteTask(taskId) { deletePlannerTask(taskId); return 'Task deleted'; },
    completeTask(taskId, actualMinutes) { return completePlannerTask(taskId, actualMinutes); },

    getEvents() { return getPlannerEvents(); },
    getEventsForDate(dateStr) { return getEventsForDate(dateStr); },
    addEvent(event) { return addPlannerEvent(event); },
    updateEvent(eventId, updates) { return updatePlannerEvent(eventId, updates); },
    deleteEvent(eventId) { deletePlannerEvent(eventId); return 'Event deleted'; },

    getGoals() { return getPlannerGoals(); },
    getActiveGoals() { return getActiveGoals(); },
    addGoal(goal) { return addPlannerGoal(goal); },
    updateGoal(goalId, updates) { return updatePlannerGoal(goalId, updates); },
    deleteGoal(goalId) { deletePlannerGoal(goalId); return 'Goal deleted'; },
    updateGoalProgress(goalId, progress) { return updateGoalProgress(goalId, progress); },

    // ── Music ──────────────────────────────────────────────────────────────────
    getMusicLibrary() {
      return (getMusicLibrary() || []).map(t => ({
        id: t.id, title: t.title, artist: t.artist, album: t.album, duration: t.duration,
      }));
    },

    /** Search library and play the best match. */
    playMusic(query) {
      const q = (query || '').toLowerCase();
      const match = (getMusicLibrary() || []).find(t =>
        t.title?.toLowerCase().includes(q) ||
        t.artist?.toLowerCase().includes(q) ||
        t.album?.toLowerCase().includes(q)
      );
      if (!match) return `No track found matching "${query}"`;
      _deps.navigate?.('music');
      _deps.playTrack?.(match);
      return `Now playing: "${match.title}"${match.artist ? ` by ${match.artist}` : ''}`;
    },

    pauseMusic() { _deps.togglePlayPause?.(); return 'Toggled play/pause'; },
    stopMusic() { _deps.stop?.(); return 'Music stopped'; },

    getPlaylists() { return getPlaylists(); },
    createPlaylist(name) { return createPlaylist(name); },
    renamePlaylist(id, name) { updatePlaylist(id, { name }); return `Playlist renamed to "${name}"`; },
    deletePlaylist(id) { deletePlaylist(id); return 'Playlist deleted'; },
    addToPlaylist(playlistId, trackIds) {
      if (!Array.isArray(trackIds)) trackIds = [trackIds];
      return addToPlaylist(playlistId, trackIds);
    },
    removeFromPlaylist(playlistId, trackId) { removeFromPlaylist(playlistId, trackId); return 'Track removed'; },

    // ── Library (PDF Books) ────────────────────────────────────────────────────
    getLibrary() { return getLibrary(); },
    searchLibrary(query) {
      const q = (query || '').toLowerCase();
      return (getLibrary() || []).filter(b =>
        b.title?.toLowerCase().includes(q) || b.author?.toLowerCase().includes(q)
      );
    },
    async openBook(bookId) {
      if (!ipc) return 'IPC unavailable';
      const book = (getLibrary() || []).find(b => b.id === bookId);
      if (!book) return `Book id ${bookId} not found`;
      return ipc.invoke('open-pdf-viewer', book);
    },
    getFolders() { return getFolders(); },
    createFolder(name, parentFolderId) { return createFolder(name, parentFolderId); },
    renameFolder(id, name) { renameFolder(id, name); return `Folder renamed to "${name}"`; },
    async deleteFolder(id) { return deleteFolder(id); },

    // ── Syllabus ───────────────────────────────────────────────────────────────
    getSyllabus() { return getSyllabus(); },
    getSyllabusConfig() { return getSyllabusConfig(); },
    updateChapterStatus(classId, subjectId, chapterId, statusUpdate) {
      updateChapterStatus(classId, subjectId, chapterId, statusUpdate);
      return 'Chapter status updated';
    },

    // ── Analytics & Streak ─────────────────────────────────────────────────────
    getStreak() { return updateStreak(); },       // Returns live streak stats
    getStreakSettings() { return getStreakSettings(); },
    setStreakSettings(cfg) { setStreakSettings(cfg); return 'Streak settings updated'; },
    getAnalyticsSummary() { return getAnalyticsAggregates(); },

    // ── Study History ──────────────────────────────────────────────────────────
    getStudyHistory() { return getStudyHistory(); },
    getMockTests() { return getMockTests(); },
    addMockTest(data) { return addMockTest(data); },
    deleteMockTest(id) { deleteMockTest(id); return 'Mock test deleted'; },
    getRefills() { return getRefills(); },
    addRefill(note) { return addRefill({ note }); },

    // ── Raw IPC ────────────────────────────────────────────────────────────────
    /**
     * Call any IPC channel directly.
     * Example: window.__orbit.ipcInvoke('set-gemini-model', 'gemini-2.0-flash')
     */
    async ipcInvoke(channel, ...args) {
      if (!ipc) return null;
      return ipc.invoke(channel, ...args);
    },

    ipcSend(channel, ...args) {
      if (!ipc) return;
      ipc.send(channel, ...args);
    },
  };
}
