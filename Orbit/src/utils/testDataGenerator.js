/**
 * TEST DATA GENERATOR
 * Generates random study sessions for testing Analytics graphs.
 * Supports Past (Backfill) and Future (Prediction) modes.
 */

import { getAnalyticsLogs, setAnalyticsLogs, getSyllabusConfig, setAccountCreatedAt } from './store';

const TEST_PREFIX = 'test-';

/**
 * Generate random test data
 * @param {number} totalDays - Number of days to generate data for
 * @param {string} mode - 'past' | 'future'
 *   - 'past': Generates data ending today, going back totalDays. Updates account createdAt.
 *   - 'future': Generates data starting tomorrow, going forward totalDays.
 */
export const generateRandomTestData = (totalDays = 60, mode = 'past') => {
    const logs = getAnalyticsLogs();
    const config = getSyllabusConfig();
    const classes = config?.classes || [
        { id: 'class11', subjects: [{ id: 'math' }, { id: 'physics' }, { id: 'chemistry' }] }
    ];

    const now = new Date();
    let sessionsCreated = 0;
    let startDate, direction;

    if (mode === 'past') {
        // Start from totalDays ago
        startDate = new Date(now);
        startDate.setDate(startDate.getDate() - totalDays);
        direction = 1; // Move forward towards today

        // Update account creation date to match start specific for past data
        // Resetting the time to midnight for clean start
        const accountStartDate = new Date(startDate);
        accountStartDate.setHours(0, 0, 0, 0);
        setAccountCreatedAt(accountStartDate.toISOString());
    } else {
        // Start from tomorrow
        startDate = new Date(now);
        startDate.setDate(startDate.getDate() + 1);
        direction = 1; // Move forward into future
    }

    for (let day = 0; day < totalDays; day++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + (day * direction));

        // Random: 0-3 sessions this day (30% chance of NO sessions)
        const sessionsToday = Math.random() < 0.3 ? 0 : Math.floor(Math.random() * 3) + 1;

        for (let s = 0; s < sessionsToday; s++) {
            // Random time of day (08:00 to 22:00)
            date.setHours(8 + Math.floor(Math.random() * 14), Math.floor(Math.random() * 60), 0, 0);

            // Random duration: 15-180 minutes
            // Skewed towards 45-90 mins
            const minutes = 30 + Math.floor(Math.random() * 150);

            // Random class
            const cls = classes[Math.floor(Math.random() * classes.length)];
            const subjects = cls.subjects || [];

            // Build random context breakdown
            const breakdown = {};
            // 90% chance of having context (assigned subjects)
            if (subjects.length > 0 && Math.random() < 0.9) {
                breakdown[cls.id] = {};

                // Pick 1-2 subjects randomly
                const numSubjects = Math.random() > 0.7 ? 2 : 1;
                const shuffledSubjects = [...subjects].sort(() => 0.5 - Math.random());
                const selectedSubjects = shuffledSubjects.slice(0, numSubjects);

                let remaining = minutes;

                selectedSubjects.forEach((sub, idx) => {
                    const subMins = idx === selectedSubjects.length - 1
                        ? remaining
                        : Math.floor(remaining * (0.4 + Math.random() * 0.4)); // Split roughly
                    remaining -= subMins;

                    if (subMins > 0) {
                        // Generate Chapter ID: e.g. m11-05
                        // Format: first char of subject + class number (11/12) + '-' + padded number
                        const subjectPrefix = sub.id.charAt(0); // m, p, c
                        const classNum = cls.id.replace('class', ''); // 11, 12
                        // Limit to 12 chapters to hit real ones frequently
                        const chapterNum = String(Math.floor(Math.random() * 12) + 1).padStart(2, '0');
                        const chapterId = `${subjectPrefix}${classNum}-${chapterNum}`;

                        breakdown[cls.id][sub.id] = {
                            [chapterId]: subMins
                        };
                    }
                });
            }

            const id = `${TEST_PREFIX}${date.getTime()}-${s}`;
            logs[id] = {
                id,
                startTime: date.toISOString(),
                endTime: new Date(date.getTime() + minutes * 60000).toISOString(),
                status: 'completed',
                activeMinutes: minutes,
                summary: {
                    totalActiveMinutes: minutes,
                    contextBreakdown: breakdown
                }
            };
            sessionsCreated++;
        }
    }

    setAnalyticsLogs(logs);
    return { sessionsCreated, days: totalDays, mode };
};

/**
 * Clear all test data
 */
export const clearTestData = () => {
    const logs = getAnalyticsLogs();
    const clean = {};
    let removed = 0;

    Object.entries(logs).forEach(([id, session]) => {
        if (id.startsWith(TEST_PREFIX)) {
            removed++;
        } else {
            clean[id] = session;
        }
    });

    setAnalyticsLogs(clean);
    return { removed };
};

/**
 * Get test data count
 */
export const getTestDataStats = () => {
    const logs = getAnalyticsLogs();
    let test = 0, real = 0;

    Object.keys(logs).forEach(id => {
        if (id.startsWith(TEST_PREFIX)) test++;
        else real++;
    });

    return { testSessions: test, realSessions: real };
};
